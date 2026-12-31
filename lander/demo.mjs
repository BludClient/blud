// Deploys the repaired examples and uses them for real: SOL and tokens move, thefts are refused, and
// after every step the account on chain must hold exactly what the interpreter says it should.
import fs from 'node:fs'; import path from 'node:path';
import { build, encode, decodeState, sha256, TOKEN } from './codegen.js'; import { examples } from './examples.js'; import { showAction } from './engine.js';
import { readProgram, compareBytes, deployPlan, createAccount, rent, setRent, derive, unb58, b58, unb64, onCurve, SYSTEM } from './solana.js';
const LOADER = 'BPFLoaderUpgradeab1e11111111111111111111111', HOLDERS = 'ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL', TOKENS = b58(TOKEN), R = k => ({ key: k }), W = k => ({ key: k, writable: true }), S = (k, writable = false) => ({ key: k, signer: true, writable });
let turn = 0; // Two identical transactions count as one on Solana, so each step asks for a slightly different compute limit.
const unique = () => ({ program: 'ComputeBudget111111111111111111111111111111', accounts: [], data: cat([2], le(150_000 + ++turn, 4)) });
const le = (n, size) => { const o = new Uint8Array(size); let v = BigInt(n); for (let i = 0; i < size; i++, v >>= 8n) o[i] = Number(v & 255n); return o; }, cat = (...a) => new Uint8Array(a.flatMap(x => [...x]));
const person = id => { const v = new DataView(unb58(id).buffer); return Object.fromEntries([0, 1, 2, 3].map(i => ['#' + i, v.getBigUint64(i * 8, true)])); }, plain = v => JSON.stringify(v, (_, x) => typeof x === 'bigint' ? String(x) : x);
const holder = (owner, mint) => derive([unb58(owner), TOKEN, unb58(mint)], HOLDERS), openHolder = async (payer, owner, mint) => ({ program: HOLDERS, accounts: [S(payer, true), W(await holder(owner, mint)), R(owner), R(mint), R(SYSTEM), R(TOKENS)], data: new Uint8Array([1]) });
async function bumpOf(seed, program) { for (let b = 255; b; b--) { const h = new Uint8Array(await crypto.subtle.digest('SHA-256', cat(seed, [b], unb58(program), new TextEncoder().encode('ProgramDerivedAddress')))); if (!onCurve(h)) return [b58(h), b]; } }

export const codeOf = m => Number(/Custom\D{0,4}(\d+)/.exec(m)?.[1] ?? /custom program error: (0x[0-9a-f]+)/i.exec(m)?.[1] ?? NaN); // servers word this in different ways
const settled = async (url, id) => { for (let t = 0; ; t++) try { return await readProgram(url, id); } catch (e) { if (t > 9) throw e; await new Promise(r => setTimeout(r, 1500)); } };

export async function demo({ key, fresh, sendAll, ask, realSol, priceOnly, url, cluster, payer, folder, out }) {
  const real = await ask(url, 'getGenesisHash', []) === '5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d', price = real ? 100_000 : 0; if (real && !realSol && !priceOnly) throw new Error('This is mainnet and spends real SOL. Add --real-sol if you mean it');
  try { setRent((await ask(url, 'getMinimumBalanceForRentExemption', [0])) / 128); } catch (e) { if (real) throw e; }
  fs.mkdirSync(folder, { recursive: true });
  const keep = name => { const f = path.join(folder, name); if (fs.existsSync(f)) return key(new Uint8Array(JSON.parse(fs.readFileSync(f, 'utf8')))); const k = fresh(); if (!priceOnly) fs.writeFileSync(f, JSON.stringify([...k.secret]), { mode: 0o600, flag: 'wx' }); return k; }; // kept, so a run that stops halfway loses nothing
  const bob = keep('bob-keypair.json'), A = payer.id, B = bob.id, keys = { [A]: payer, [B]: bob }, send = (list, note) => sendAll(url, A, keys, list, note, price), sol = async k => BigInt((await ask(url, 'getBalance', [k, { commitment: 'confirmed' }])).value), account = async k => unb64((await ask(url, 'getAccountInfo', [k, { encoding: 'base64', commitment: 'confirmed' }])).value.data[0]);
  const plays = [ // who, action, and the failure it must end in
    ['game', [['Alice', { $tag: 'Play', 0: 4n }], ['Bob', { $tag: 'Play', 0: 0n }], ['Bob', { $tag: 'Play', 0: 4n }, 'Taken'], ['Alice', { $tag: 'Play', 0: 9n }, 'Outside']]],
    ['bank', [['Alice', { $tag: 'Join' }], ['Bob', { $tag: 'Join' }], ['Alice', { $tag: 'Deposit', 0: 3000000n }], ['Alice', { $tag: 'Send', to: 1n, amount: 1000000n }], ['Alice', { $tag: 'Send', to: 0n, amount: 1000000n }, 'Same'], ['Bob', { $tag: 'Withdraw', 0: 1000001n }, 'NotEnough'], ['Bob', { $tag: 'Withdraw', 0: 1000000n }], ['Alice', { $tag: 'Withdraw', 0: 2000000n }]]],
    ['allowance', [['Alice', { $tag: 'Fill', 0: 500n }], ['Alice', { $tag: 'Grant', to: person(B), amount: 100n }], ['Bob', { $tag: 'Spend', 0: 60n }], ['Bob', { $tag: 'Spend', 0: 60n }, 'TooMuch'], ['Bob', { $tag: 'Grant', to: person(B), amount: 400n }, 'NotOwner'], ['Bob', { $tag: 'Spend', 0: 40n }]]]
  ].map(([id, steps]) => { const x = examples.find(e => e.id === id); return { x, steps, B: build(x.source.replace(...x.fix)) }; });
  let needs = 30_000_000;
  for (const p of plays) {
    p.key = keep(`${p.x.id}-program.json`);
    keys[p.key.id] = p.key; p.buffer = fresh(); keys[p.buffer.id] = p.buffer; const there = !!(await ask(url, 'getAccountInfo', [p.key.id, { encoding: 'base64' }])).value; p.done = there && compareBytes(p.B.elf, (await readProgram(url, p.key.id)).bytes).match;
    if (!p.done) { p.plan = await deployPlan({ payer: A, buffer: p.buffer.id, program: p.key.id, elf: p.B.elf, upgrade: there }); needs += p.plan.needs + p.plan.fees; }
  }
  if (priceOnly) { console.log(`${A}\nhas ${Number(await sol(A)) / 1e9} SOL and should hold ${(Math.ceil(needs / 1e6) / 1e3)} SOL before the demo. Nothing was sent.`); return; }
  const have = Number(await sol(A)); if (have < needs) throw new Error(`${A} has ${have / 1e9} SOL, and this needs about ${(Math.ceil(needs / 1e6) / 1e3)}${real ? '' : '. Free devnet SOL: https://faucet.solana.com'}`);
  const result = { cluster, at: new Date().toISOString(), programs: [] };
  // An upload that stopped halfway leaves SOL in a buffer. Close any from earlier runs first, which pays it back.
  const list = path.join(folder, 'buffers.json'), used = fs.existsSync(list) ? JSON.parse(fs.readFileSync(list, 'utf8')) : [], open = []; for (const b of used) if ((await ask(url, 'getAccountInfo', [b, { encoding: 'base64' }])).value) open.push(b);
  fs.writeFileSync(list, JSON.stringify([...open, ...plays.filter(p => !p.done).map(p => p.buffer.id)]));
  if (open.length) { await send(open.map(b => [{ program: LOADER, accounts: [W(b), W(A), S(A)], data: le(5, 4) }])); console.log(`Got back the SOL from ${open.length} unfinished upload${open.length > 1 ? 's' : ''}`); }
  await send([[{ program: SYSTEM, accounts: [S(A, true), W(B)], data: cat(le(2, 4), le(10_000_000, 8)) }]]);
  for (const p of plays) {
    const P = p.B.program, program = p.key.id, state = fresh(), M = P.money, steps = []; keys[state.id] = state; console.log(`\n${p.x.name}  ${program}`);
    if (p.done) console.log('  already deployed, byte for byte'); else { const note = `The SOL in buffer ${p.buffer.id} can be recovered with: solana program close --buffers`; await send([p.plan.open], note); await send(p.plan.writes, note); await send([p.plan.finish], note); if (!compareBytes(p.B.elf, (await settled(url, program)).bytes).match) throw new Error('The deployed bytes differ from the source'); console.log(`  deployed ${p.B.elf.length} bytes, checked byte for byte`); }
    let mint, boss, bump = 255, setup = [createAccount(A, state.id, rent(p.B.space), p.B.space, program)];
    if (M === 'token') {
      mint = fresh(); keys[mint.id] = mint; [boss, bump] = await bumpOf(unb58(state.id), program);
      await send([[createAccount(A, mint.id, rent(82), 82, TOKENS), { program: TOKENS, accounts: [W(mint.id)], data: cat([20, 0], unb58(A), [0]) }, await openHolder(A, A, mint.id), await openHolder(A, B, mint.id), await openHolder(A, boss, mint.id), { program: TOKENS, accounts: [W(mint.id), W(await holder(A, mint.id)), S(A)], data: cat([7], le(1000, 8)) }]]);
    }
    const call = async (who, data) => ({ program, data, accounts: [W(state.id), ...P.signed ? [S(who, M === 'sol')] : [], ...M === 'sol' ? [R(SYSTEM)] : [], ...M === 'token' ? [W(await holder(who, mint.id)), W(await holder(boss, mint.id)), R(boss), R(TOKENS)] : []] });
    const tokens = async k => new DataView((await account(await holder(k, mint.id))).buffer).getBigUint64(64, true), wealth = M === 'sol' ? async () => [await sol(B), await sol(state.id)] : M === 'token' ? async () => [await tokens(B), await tokens(boss)] : async () => [0n, 0n];
    const [started] = await send([[...setup, await call(A, encode(P, null, bump))]]); let want = P.start(); if (P.startsSigned) for (const k of ['owner', 'spender']) want[k] = person(A);
    const same = async what => { const got = decodeState(P, await account(state.id)); if (plain(got) !== plain(want)) throw new Error(`${what}: the chain holds ${plain(got)} instead of ${plain(want)}`); }; await same('start'); steps.push({ who: 'Alice', action: 'start()', result: 'went through', id: started });
    for (const [name, action, fails] of p.steps) {
      const who = name === 'Bob' ? B : A, text = showAction(action).replace('someone', 'Bob'), before = await wealth(), held = want['@held'] ?? 0n; let id, why, code = 0;
      try { [id] = await send([[unique(), await call(who, encode(P, action))]]); } catch (e) { why = e.message; code = codeOf(why); if (!fails) throw e; }
      const expected = fails ? p.B.idl.errors.find(e => e.name === fails).code : 0; if (code !== expected) throw new Error(`${text} should have ended in ${fails ?? 'success'}, but ${Number.isNaN(code) ? `Solana said: ${why}` : `the code was ${code}`}`);
      if (!fails) P.apply(want, { ...action, '@by': person(who) }); await same(text);
      const now = await wealth(), moved = (want['@held'] ?? 0n) - held; if (M && (now[1] - before[1] !== moved || name === 'Bob' && now[0] - before[0] !== -moved)) throw new Error(`${text}: the balances on chain moved by the wrong amount`);
      const result = fails ? `refused: ${fails}` : moved ? `went through, ${moved > 0n ? `took in ${moved}` : `paid out ${-moved}`} ${M === 'sol' ? 'lamports' : 'tokens'}` : 'went through'; steps.push({ who: name, action: text, result, id }); console.log(`  ${name.padEnd(5)} ${text.padEnd(44)} ${result}`);
    }
    result.programs.push({ id: p.x.id, name: p.x.name, program, state: state.id, sha256: await sha256(p.B.elf), bytes: p.B.elf.length, steps });
  }
  const left = await sol(B); if (left > 0n) await send([[{ program: SYSTEM, accounts: [S(B, true), W(A)], data: cat(le(2, 4), le(left, 8)) }]]); // Bob was only here for the demo
  fs.writeFileSync(out, JSON.stringify(result, null, 1) + '\n'); console.log(`\nThis run cost ${((have - Number(await sol(A))) / 1e9).toFixed(6)} SOL.\nEverything on chain matched. The explore page now lists it, from ${out}`); return result;
}
