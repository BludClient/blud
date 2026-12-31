import test from 'node:test'; import assert from 'node:assert/strict';
import { programs } from './programs.mjs';
import { compile, attack, replay, explore, showAction, SourceError } from '../lander/engine.js';
import { examples } from '../lander/examples.js';
const hit = (src, seed = 1, ms = 3000) => { const P = compile(src), A = attack(P, seed), r = A.run(ms); return { P, A, r, text: r.found?.acts.map(showAction).join(' ') }; };
const want = { vault: '.Deposit(1) .Lock .Withdraw(1)', wallet: '.Deposit(1) .Withdraw { amount: 1 }', escrow: '.SetPrice(1) .Buy { agreed: 0 }', pool: /^\.Sell(Sol|Tokens)\(1\)$/, own: '.Add(1) .Reset' };
for (const x of examples.filter(x => x.id in want)) test(`${x.id}: found and reduced from any seed`, () => { for (let s = 1; s <= 25; s++) { const h = hit(x.source, s); want[x.id] instanceof RegExp ? assert.match(h.text, want[x.id]) : assert.equal(h.text, want[x.id]); assert.ok(h.r.found.proven); assert.ok(replay(h.P, h.r.found.acts).steps.at(-1).broken); } });
test('curve: holds as written', () => { const h = hit(examples.find(x => x.id === 'curve').source, 5, 1500); assert.equal(h.r.found, undefined); for (const v of Object.values(h.A.stats.kinds)) assert.ok(v.ok > 50); });
for (const x of examples.filter(x => x.fix)) test(`${x.id}: the fix holds`, () => { assert.equal(x.source.split(x.fix[0]).length, 2); const h = hit(x.source.replace(...x.fix), 3, 1200); assert.equal(h.r.found, undefined); for (const [k, v] of Object.entries(h.A.stats.kinds)) assert.ok(v.ok > 50, k); assert.equal(explore(h.P, { depth: 4 }).found, null); });
const prog = (body, { rule = 'assert after.n < 1000000', f = 'n: u64', s = 'n: 0', a = 'Go(u64)', extra = '' } = {}) => `struct S { ${f} }\nenum Action { ${a} }\nenum Error { No, Bad(u8) }\n${extra}\nfn start() -> S { S { ${s} } }\nfn apply(mut v: S, action: Action) fails { Error } {\n${body}\n}\nfn check(before: S, after: S) { ${rule} }`;
const once = (body, action, o) => { const P = compile(prog(body, o)); return replay(P, [action]).steps[0]; }, go = n => ({ $tag: 'Go', 0: n });
test('overflow, underflow and division by zero reject the transaction and undo it', () => {
  const m = b => `match action { .Go(n) => { v.n = 5\n ${b} } }`;
  for (const [b, k] of [['v.n = n * n', 'u64 overflow'], ['v.n = 1 - n', 'u64 overflow'], ['v.n = 1 / (n - n)', 'division by zero'], ['while true { }', 'ran for too long']]) { const r = once(m(b), go(2n ** 63n)); assert.equal(r.rejected, k); assert.equal(r.after.n, 0n); }
});
test('integer maths is exact above 2^53 and conversions wrap', () => { assert.equal(once('match action { .Go(n) => { v.n = n + 1 } }', go(2n ** 60n), { rule: 'assert true' }).after.n, 2n ** 60n + 1n); assert.equal(once('match action { .Go(n) => { v.n = n.to_u8().to_u64() } }', go(257n)).after.n, 1n); });
test('loops, helpers, methods, guards, consts and struct update', () => {
  const r = once(`match action { .Go(n) if n > LIMIT => fail .No\n .Go(n) => { let sum: u64 = 0\n for i in 0..=n { if i == 2 { continue }\n sum += i }\n v = S { n: S.twice(v, sum), ..v }\n v.bump() } }`, go(4n), { f: 'n: u64, k: u8', s: 'n: 0, k: 9', extra: 'const LIMIT: u64 = 10\nfn S.twice(s: S, x: u64) -> u64 { if x > 100 { return 0 }\n x * 2 }\nfn S.bump(mut s: S) { s.n += 1 }' });
  assert.deepEqual(r.after, { n: 17n, k: 9n });
});
test('copies do not share state', () => { assert.equal(once('let old = v.clone()\n v.n = 7\n match action { .Go(_) => { v.n += old.n } }', go(1n)).after.n, 7n); });
test('mistakes are reported on the right line, never as a crash', () => {
  for (const [b, line, re] of [['match action { .Go(n) => { v.m = n } }', 6, /no field called m/], ['match action { .Go(n) => { x = 1 } }', 6, /nothing called x/], ['match action { .Nope => {} }', 6, /no variant called Nope/], ['v.n = true', 6, /should be u64/], ['if v.n { }', 6, /should be bool/], ['\nlet z = [1]', 7, /what this list holds/], ['\nlet z = 5', 7, /needs a type/], ['\nlet z = v', 7, /clone/], ['match action { }', 6, /doesn’t cover Go/], ['v.n = 1 +', 7, /Expected a value/], ['before.n = 1', 6, /nothing called before/], ['fail .Maybe', 6, /no variant/]])
    assert.throws(() => compile(prog(b)), e => { assert.ok(e instanceof SourceError, String(e.stack)); assert.match(e.message, re); assert.equal(e.line, line + 1, b); return true; });
  assert.throws(() => compile(''), /Add a function called start/);
});
test('damaged source never crashes the reader', () => { const pool = [...examples.map(x => x.source), programs.lists, programs.text, programs.generics]; let r = 1; const rnd = n => (r = r * 48271 % 2147483647) % n; for (let i = 0; i < 6000; i++) { let s = pool[i % pool.length]; const p = rnd(s.length); s = i & 1 ? s.slice(0, p) + s.slice(p + 1 + rnd(12)) : s.slice(0, p) + '{}().,=>+*!"#Aé1'[rnd(16)] + s.slice(p); try { compile(s); } catch (e) { assert.ok(e instanceof SourceError, e.stack + s.slice(p - 40, p + 40)); } } });
test('speed', () => { const h = hit(examples[0].source.replace(...examples[0].fix), 1, 1000); console.log('# transactions per second:', h.A.stats.sent); assert.ok(h.A.stats.sent > 100000); });
test('runaway recursion, bad constants and a failing start are reported', () => {
  assert.equal(once('match action { .Go(n) => { v.n = spin(n) } }', go(1n), { extra: 'fn spin(n: u64) -> u64 { spin(n) }' }).rejected, 'too many nested calls');
  const bad = (src, re) => assert.throws(() => compile(src), e => e instanceof SourceError && re.test(e.message));
  bad(prog('', { extra: 'const X: u64 = 1 / 0' }), /constant/); bad(prog('', { extra: 'const X: u64 = f()\nfn f() -> u64 { 1 }' }), /Constants/);
  bad(prog('', { s: 'n: 0 - 1' }), /start stopped/); bad(prog('v.n = ' + '('.repeat(50000) + '1'), /nested too deeply/);
});
