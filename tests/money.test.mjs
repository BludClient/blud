// Programs that move real SOL or tokens: the interpreter, Blud's machine and (through money.py) a real Solana runtime must agree on every balance.
import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import { createHash } from 'node:crypto';
import { compile, Trap, clone, person, drawAct, SourceError } from '../lander/engine.js'; import { build, encode, decodeState, TOKEN } from '../lander/codegen.js'; import { chain } from '../lander/vm.js'; import { onCurve } from '../lander/solana.js'; import { examples } from '../lander/examples.js'; import { programs } from './programs.mjs';
export const authority = (key, bump, program) => { const h = createHash('sha256').update(key).update(new Uint8Array([bump])).update(program).update('ProgramDerivedAddress').digest(); return onCurve(h) ? null : new Uint8Array(h); };
const PID = new Uint8Array(32).fill(7), KEY = new Uint8Array(32).fill(9); let BUMP = 255; while (!authority(KEY, BUMP, PID)) BUMP--;
const CODES = { 'division by zero': 2, 'shift out of range': 3, 'list position out of range': 5, 'paying more than is held': 6 }, out = {}, hex = b => Buffer.from(b).toString('hex');
const who = k => { const b = new Uint8Array(32); new DataView(b.buffer).setBigUint64(0, k['#0'], true); return b; }, rng = seed => n => (seed = seed * 48271 % 2147483647) % n;
const keep = (cases, x, ix, note) => cases.push({ note, ix: hex(ix), code: x.outside ? 'outside' : x.error ?? Number(x.code), accounts: x.list.map((a, i) => ({ key: hex(a.key), signer: !!a.signer, writable: !!a.writable, owner: hex(a.owner), lamports: String(a.lamports), data: hex(a.data), builtin: !!a.builtin, after: { lamports: String(x.now[i].lamports), data: hex(x.now[i].data) } })) });
const all = { ...Object.fromEntries(examples.map(x => [x.id, x.source])), ...programs };
for (const id of ['bank', 'allowance']) { const x = examples.find(e => e.id === id); all[id + '_fixed'] = x.source.replace(...x.fix); all[id + '_guarded'] = x.source; }
const mine = Object.entries(all).filter(([, s]) => compile(s).money);
const make = B => chain(B, { program: PID, key: KEY, token: TOKEN, authority: (k, b, p) => authority(k, b === 255 ? BUMP : b, p) });
for (const [name, src] of mine) test(`${name}: every balance agrees`, () => {
  const guard = name.endsWith('_guarded'), B = build(src, { guard }), P = B.program, r = rng(name.length * 7919 + 3), cases = [], seen = {}; let w, ref, most = 0;
  const begin = () => { w = make(B); const ix = encode(P, null, BUMP), x = w.send(ix, who(person(1))); assert.equal(x.code, 0n, JSON.stringify(x.error ?? String(x.code))); if (cases.length < 3) keep(cases, x, ix, 'start'); ref = P.start(); assert.deepEqual(decodeState(P, w.me.data), ref); }; begin();
  for (let i = 0; i < 1500; i++) {
    if (i % 30 === 0) begin(); const a = drawAct(P, r, [ref['@held']]), next = clone(ref), before = clone(ref), by = who(a['@by']); let want = 0;
    try { P.apply(next, a); if (guard) P.check(before, next, a); } catch (e) { want = e instanceof Trap ? CODES[e.kind] ?? (/overflow/.test(e.kind) ? 1 : e.kind) : e.value ? B.idl.errors.find(x => x.name === e.value.$tag).code : e.constructor.name === 'Broken' || e.at || e.line ? 4 : (() => { throw e; })(); }
    const mineBefore = P.money === 'sol' ? w.own(by).lamports : new DataView(w.own(by).purse.buffer).getBigUint64(64, true), ix = encode(P, a), x = w.send(ix, by), moved = next['@held'] - ref['@held'];
    if (!want && moved > mineBefore) want = 'outside';
    assert.equal(x.outside ? 'outside' : x.error ?? Number(x.code), want, `${i} ${JSON.stringify(a, (_, v) => typeof v === 'bigint' ? String(v) : v)}`); seen[want] = (seen[want] ?? 0) + 1; most = Math.max(most, x.used);
    if (!want) { ref = next; assert.deepEqual(decodeState(P, w.me.data), ref); const now = P.money === 'sol' ? w.own(by).lamports : new DataView(w.own(by).purse.buffer).getBigUint64(64, true); assert.equal(now, mineBefore - moved);
      const vault = P.money === 'sol' ? w.me.lamports - BigInt(128 + B.space) * 6960n : new DataView(w.me.vault.buffer).getBigUint64(64, true); assert.equal(vault, ref['@held'], 'the program holds exactly what it says'); }
    if (i < 150) keep(cases, x, ix, JSON.stringify(a, (_, v) => typeof v === 'bigint' ? String(v) : v));
  }
  console.log(`# ${name.padEnd(17)} ${B.elf.length} bytes, up to ${most} compute units, results ${JSON.stringify(seen)}`); out[name] = { elf: hex(B.elf), cases };
});
test('swapped, fake and missing accounts never move money', () => {
  const by = who(person(1)), other = new Uint8Array(32).fill(3), zero = new Uint8Array(32);
  for (const name of ['bank', 'allowance_fixed']) {
    const B = build(all[name]), P = B.program, cases = [], tok = P.money === 'token', w = make(B), put = (what, f, code, ix, sender = by) => { const list = w.accounts(sender).map(a => ({ ...a, data: a.data.slice() })), l2 = f(list) ?? list, was = [w.me.data, w.me.lamports, w.me.vault, w.own(sender).lamports, w.own(sender).purse], x = w.send(ix, sender, l2); assert.equal(x.ok, false, what); if (code !== undefined) assert.equal(x.error ?? Number(x.code), code, what); keep(cases, x, ix, what); assert.deepEqual([w.me.data, w.me.lamports, w.me.vault, w.own(sender).lamports, w.own(sender).purse], was); };
    const start = encode(P, null, BUMP); if (tok) {
      put('vault someone else can sign for', l => { l[3].data.set(by, 32); }, 18, start); put('vault with a delegate', l => { l[3].data[72] = 1; }, 18, start); put('vault someone can close', l => { l[3].data[129] = 1; }, 18, start); put('frozen vault', l => { l[3].data[108] = 2; }, 18, start); put('empty vault', l => { l[3].data[108] = 0; }, 18, start); put('fake vault', l => { l[3].owner = other; }, 18, start); put('vault of the wrong size', l => { l[3].data = new Uint8Array(168); }, 18, start); put('wrong bump', () => {}, 18, encode(P, null, BUMP - 1)); put('own account as vault', l => { l[3] = l[2]; }, 11, start); }
    put('fake program at start', l => { l.at(-1).key = other; l.at(-1).builtin = false; }, 18, start); put('missing account at start', l => l.slice(0, -1), 11, start);
    assert.ok(w.send(start, by).ok); if (!tok) assert.ok(w.send(encode(P, { $tag: 'Join' }), by).ok); const fill = encode(P, { $tag: tok ? 'Fill' : 'Deposit', 0: 1000n }), x = w.send(fill, by); assert.ok(x.ok, String(x.error ?? x.code)); keep(cases, x, fill, 'fill');
    const take = encode(P, { $tag: tok ? 'Fill' : 'Deposit', 0: 5n }), pay = encode(P, { $tag: tok ? 'Spend' : 'Withdraw', 0: 5n }); if (tok) assert.ok(w.send(encode(P, { $tag: 'Grant', to: person(1), amount: 500n }), by).ok);
    for (const [k, ix] of [['take', take], ['pay', pay]]) {
      put(`${k}: fake program`, l => { l.at(-1).key = other; l.at(-1).builtin = false; }, 18, ix); put(`${k}: not signed`, l => { l[1].signer = false; }, 17, ix); put(`${k}: no accounts`, l => l.slice(0, 2), 11, ix); put(`${k}: extra account`, l => [...l, { key: other, owner: zero, lamports: 1000000n, data: new Uint8Array() }], 11, ix);
      if (tok) { put(`${k}: another vault`, l => { l[3].key = other; }, 18, ix); put(`${k}: another authority`, l => { l[4].key = other; }, k === 'take' ? undefined : undefined, k === 'pay' ? ix : encode(P, { $tag: 'Spend', 0: 6n })); put(`${k}: vault as own account`, l => { l[2] = l[3]; }, 11, ix); put(`${k}: another token`, l => { l[2].data[0] = 77; }, undefined, ix); put(`${k}: not a token account`, l => { l[2].owner = other; }, undefined, ix); }
      else put(`${k}: state as signer`, l => { l[1] = l[0]; }, 11, ix);
    }
    if (tok) put('taking from someone else', l => { l[2].data.set(other, 32); }, undefined, take);
    const p = w.send(pay, by); assert.ok(p.ok, String(p.error ?? p.code)); keep(cases, p, pay, 'pay'); out[name + '_attacks'] = { elf: hex(B.elf), cases };
  }
});
test('money can’t be made, stored or copied', () => {
  const s = examples.find(x => x.id === 'bank').source, bad = (a, b, re) => { assert.ok(s.includes(a)); assert.throws(() => compile(s.replace(a, b)), e => e instanceof SourceError && re.test(e.message)); };
  bad('money.take(n)', 'money.held += n', /only moves/); bad('money.take(n)', 'money = Sol { held: 9 }', /only moves|can’t be made/); bad('money.take(n)', 'let m = Sol { held: 1 }', /can’t be made/); bad('money.take(n)', 'let m = money', /copy/); bad('money.take(n)', 'let m = money.clone()', /no \.clone/); bad('Join, Deposit(u64)', 'Join, X(Sol), Deposit(u64)', /can’t be stored/); bad('balances: [u64; 3] }', 'balances: [u64; 3], m: Option<Sol> }', /can’t be stored|never copies/); bad('mut money: Sol)', 'money: Sol)', /mut/); bad('money.take(n)', 'money.take(1u8)', /u64/); bad('assert money.held == owed', 'money.take(1)\n assert money.held == owed', /mut/);
});
process.on('exit', () => { if (process.env.CASES) fs.writeFileSync(process.env.CASES, JSON.stringify(out)); });
