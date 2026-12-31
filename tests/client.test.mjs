// The generated TypeScript client must send exactly what the compiler expects and read back exactly what it stores.
import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { createHash } from 'node:crypto'; import { stripTypeScriptTypes } from 'node:module'; import { pathToFileURL } from 'node:url';
import { build, encode, TOKEN } from '../lander/codegen.js'; import { makeClient, actionName } from '../lander/client.js'; import { drawAct, person } from '../lander/engine.js'; import { chain } from '../lander/vm.js'; import { unb58, onCurve } from '../lander/solana.js'; import { examples } from '../lander/examples.js'; import { programs } from './programs.mjs';
const sha = (...a) => { const h = createHash('sha256'); a.forEach(x => h.update(x)); return new Uint8Array(h.digest()); }, pda = (seeds, bump, p) => { const h = sha(...seeds, new Uint8Array([bump]), p, 'ProgramDerivedAddress'); return onCurve(h) ? null : h; };
// Just enough of @solana/web3.js to run the client.
class PublicKey { constructor(b) { this.b = typeof b === 'string' ? unb58(b) : new Uint8Array(b); } toBytes() { return this.b; } static findProgramAddressSync(s, p) { for (let i = 255; i; i--) { const a = pda(s, i, p.b); if (a) return [new PublicKey(a), i]; } } }
globalThis.WEB3 = { PublicKey, SystemProgram: { programId: new PublicKey(new Uint8Array(32)), createAccount: x => ({ made: x }) }, TransactionInstruction: class { constructor(o) { Object.assign(this, o); } } };
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'blud-client-')); process.on('exit', () => fs.rmSync(dir, { recursive: true, force: true }));
const all = { ...Object.fromEntries(examples.map(x => [x.id, x.source])), ...programs, names: `struct S { state: u64 }
enum Action { Send { state: u64, new: u8, text: u64 }, Delete(u64), Start, Create { data: u8, by: u64 } }
fn start() -> S { S { state: 0 } }
fn apply(mut s: S, action: Action) { match action { .Send { state, new: a, text } => { s.state = state / 2 + text / 2 + a.to_u64() }\n .Delete(n) => { s.state = n }\n .Start => {}\n .Create { data, by } => { s.state = by } } }
fn check(a: S, b: S) { assert b.state >= 0 }
` }, bytes = k => { const b = new Uint8Array(32), v = new DataView(b.buffer); for (let i = 0; i < 4; i++) v.setBigUint64(i * 8, k['#' + i], true); return b; };
for (const [name, src] of Object.entries(all)) test(`${name}: the client matches the program`, async () => {
  const B = build(src), P = B.program, code = makeClient(B.idl), line = /^import \{([^}]*)\} from '@solana\/web3.js';$/m; assert.match(code, line);
  const file = path.join(dir, name + '.mjs'); fs.writeFileSync(file, stripTypeScriptTypes(code).replace(line, 'const { PublicKey, SystemProgram, TransactionInstruction } = globalThis.WEB3;')); const C = await import(pathToFileURL(file));
  let a = name.length + 1; const r = m => (a = a * 48271 % 2147483647) % m, ID = new PublicKey(new Uint8Array(32).fill(7)), STATE = new PublicKey(new Uint8Array(32).fill(9)), mint = new PublicKey(new Uint8Array(32).fill(5));
  const plain = (v, t) => { const d = P.types.get(t); if (t === 'Key') return new PublicKey(bytes(v)); if (!d) return typeof v === 'bigint' && !/64/.test(t) ? Number(v) : v; if (d.k === 'text') return v; if (d.k === 'list') return v.map(x => plain(x, d.el)); const V = d.k === 'enum' ? d.variants.find(x => x.name === v.$tag) : d, o = d.k === 'enum' ? { kind: v.$tag } : {}; for (const f of V.fields) o[/^\d/.test(f.name) ? 'value' + (f.name === '0' ? '' : f.name) : f.name] = plain(v[f.name], f.t); return o; };
  const w = chain(B, { program: ID.b, key: STATE.b, token: TOKEN, authority: (k, b, p) => pda([k], b === 255 ? PublicKey.findProgramAddressSync([k], new PublicKey(p))[1] : b, p) }), token = P.money === 'token', front = by => [ID, STATE, ...P.signed ? [new PublicKey(by)] : [], ...token ? [mint] : []];
  const send = (ix, by) => { const list = w.accounts(P.signed ? by : null); assert.equal(ix.keys.length, list.length); ix.keys.forEach((k, i) => { assert.equal(k.isSigner, !!list[i].signer, `signer ${i}`); assert.equal(k.isWritable, !!list[i].writable, `writable ${i}`); if (!token || ![2, 3].includes(i)) assert.deepEqual([...k.pubkey.b], [...list[i].key], `account ${i}`); }); return w.send(new Uint8Array(ix.data), P.signed ? by : null).ok; };
  const alice = bytes(person(1)), decode = Object.entries(C).find(([k]) => k.startsWith('decode'))[1]; assert.ok(send(C.start(...front(alice)), alice)); let s = P.start(); assert.equal(C.SPACE, B.space);
  for (let i = 0; i < 300; i++) {
    const act = drawAct(P, r, []), by = P.signed ? bytes(act['@by']) : null, v = P.types.get(P.action).variants.find(x => x.name === act.$tag), ix = C[actionName(v.name)](...front(by), ...v.fields.map(f => plain(act[f.name], f.t)));
    assert.deepEqual([...ix.data], [...encode(P, act)]); if (send(ix, by)) P.apply(s, act); assert.deepEqual(decode(w.me.data), plain(s, P.state)); if (P.money) assert.equal(C.moneyHeld(w.me.data), s['@held']);
  }
  const made = await C.create({ getMinimumBalanceForRentExemption: async n => n }, ID, new PublicKey(alice), ...front(alice).slice(1)); assert.equal(made.length, token ? 4 : 2); if (token) assert.deepEqual([...made[1].keys[1].pubkey.b], [...made.at(-1).keys[3].pubkey.b]);
});
