#!/usr/bin/env node
// The Blud command line. Run it without arguments to see what it can do.
import fs from 'node:fs'; import path from 'node:path'; import net from 'node:net'; import dns from 'node:dns/promises'; import { createPrivateKey, generateKeyPairSync, sign as edSign } from 'node:crypto';
import { compile, attack, replay, showAction, show, who, SourceError } from './engine.js';
import { build, sha256 } from './codegen.js'; import { makeClient } from './client.js'; import { examples } from './examples.js';
import { CLUSTERS, rpc, readProgram, compareBytes, deployPlan, transaction, b58, b64, address } from './solana.js';
const HELP = `blud attack  program.blood [--seconds 10] [--seed 1]    look for a way to break its rule
blud build   program.blood [--out build] [--guard]     write the .so, assembly, IDL and TypeScript client
blud verify  program.blood --program ID [--cluster devnet] [--guard]   compare it with what is deployed
blud deploy  program.blood --keypair file.json [--cluster devnet] [--program-keypair file.json] [--guard]
blud demo    --keypair file.json [--cluster devnet]    deploy three examples and use them for real
blud new     folder [--template vault]                 start a project (${examples.map(x => x.id).join(', ')})
blud discover [--cluster devnet]                       ask Solana's entrypoints for the cluster version
--guard also enforces check() on chain. Deploys go to devnet, testnet or localnet. Only demo can use mainnet, with
--cluster mainnet --real-sol. Add --price to see the cost without sending anything.`;
const [cmd, ...args] = process.argv.slice(2), flags = {}, rest = [];
for (let i = 0; i < args.length; i++) if (args[i].startsWith('--')) { const k = args[i].slice(2); flags[k] = k === 'guard' || k === 'real-sol' || k === 'price' ? true : args[++i]; } else rest.push(args[i]);
const stop = (m, code = 2) => { console.error(m); process.exit(code); }, file = rest[0], source = () => { if (!file) stop(HELP); return fs.readFileSync(file, 'utf8').replaceAll('\r\n', '\n'); };
const cluster = () => { const c = flags.cluster ?? 'devnet'; return CLUSTERS[c] ?? (/^https?:/.test(c) ? c : stop(`Unknown cluster ${c}. Use ${Object.keys(CLUSTERS).join(', ')} or an address`)); };
const run = {
  attack() {
    const seconds = Number(flags.seconds ?? 10), seed = Number(flags.seed ?? 1); if (!(seconds > 0) || !Number.isInteger(seed)) stop('--seconds needs a number above 0 and --seed a whole number');
    const P = compile(source()), A = attack(P, seed), r = A.run(seconds * 1000), n = A.stats.sent.toLocaleString('en');
    if (!r.found) { console.log(`Nothing broke in ${n} transactions (seed ${seed}). This is not a proof.`); for (const [k, v] of Object.entries(A.stats.kinds)) if (!v.ok) console.log(`Warning: ${k} never succeeded, so the code after it was barely tested.`); return; }
    const { steps } = replay(P, r.found.acts), b = steps.at(-1).broken;
    console.log(`Broken in ${steps.length} step${steps.length > 1 ? 's' : ''}, found after ${n} transactions (seed ${seed})\n`);
    steps.forEach((s, i) => console.log(`  ${i + 1}. ${((who(s.action) ? who(s.action) + ' ' : '') + showAction(s.action)).padEnd(34)} ${show(s.after)}`));
    console.log(`\n${file}:${b.line}  ${b.text}${b.left !== undefined ? `\n  left ${show(b.left)}, right ${show(b.right)}` : ''}`); process.exitCode = 1;
  },
  async build() {
    const B = build(source(), flags), out = flags.out ?? 'build', base = path.join(out, path.basename(file, path.extname(file))); fs.mkdirSync(out, { recursive: true });
    fs.writeFileSync(base + '.so', B.elf); fs.writeFileSync(base + '.s', B.asm); fs.writeFileSync(base + '.idl.json', JSON.stringify(B.idl, null, 2) + '\n'); fs.writeFileSync(base + '.client.ts', makeClient(B.idl));
    console.log(`${base}.so  ${B.elf.length} bytes\nsha256 ${await sha256(B.elf)}\nAlso wrote the assembly (.s), IDL (.idl.json) and client (.client.ts)`);
  },
  async verify() {
    const B = build(source(), flags), p = await readProgram(cluster(), address(flags.program)), r = compareBytes(B.elf, p.bytes);
    console.log(r.match ? `Match: ${p.id} is exactly this source, ${B.elf.length} bytes\nsha256 ${await sha256(B.elf)}` : `No match: first difference at byte ${r.first} (yours ${r.local} bytes, deployed ${r.chain})`);
    console.log(p.authority ? `It can still be changed by ${p.authority}` : 'It can’t be changed any more'); if (!r.match) process.exitCode = 1;
  },
  async deploy() {
    if (!flags.keypair) stop('Give the paying wallet with --keypair file.json'); const url = cluster(), genesis = await rpc(url, 'getGenesisHash'); if (genesis === '5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d') stop('Blud doesn’t deploy to mainnet');
    const B = build(source(), flags), load = f => key(new Uint8Array(JSON.parse(fs.readFileSync(f, 'utf8')))), payer = load(flags.keypair), kp = flags['program-keypair'] ?? path.join(path.dirname(file), path.basename(file, path.extname(file)) + '-program.json');
    let program; if (fs.existsSync(kp)) program = load(kp); else { program = fresh(); fs.writeFileSync(kp, JSON.stringify([...program.secret]), { mode: 0o600, flag: 'wx' }); console.log(`Made a new program address, kept in ${kp}`); }
    const upgrade = !!(await rpc(url, 'getAccountInfo', [program.id, { encoding: 'base64' }])).value, buffer = fresh(), keys = Object.fromEntries([payer, program, buffer].map(k => [k.id, k])), plan = await deployPlan({ payer: payer.id, buffer: buffer.id, program: program.id, elf: B.elf, upgrade });
    const have = (await rpc(url, 'getBalance', [payer.id])).value; if (have < plan.needs + plan.fees) stop(`${payer.id} has ${have / 1e9} SOL, and this needs about ${((plan.needs + plan.fees) / 1e9).toFixed(4)} SOL`);
    const push = list => sendAll(url, payer.id, keys, list, `The SOL in buffer ${buffer.id} can be recovered with: solana program close --buffers`);
    console.log(upgrade ? 'Upgrading…' : 'Deploying…'); await push([plan.open]); await push(plan.writes); await push([plan.finish]);
    console.log(`${upgrade ? 'Upgraded' : 'Deployed'} ${program.id}\nsha256 ${await sha256(B.elf)}\nCheck it with: blud verify ${file} --program ${program.id}`);
  },
  async demo() {
    if (!flags.keypair) stop('Give the paying wallet with --keypair file.json'); const { demo } = await import('./demo.mjs'); await demo({ key, fresh, sendAll, ask, realSol: flags['real-sol'], priceOnly: flags.price, url: cluster(), cluster: flags.cluster ?? 'devnet', payer: key(new Uint8Array(JSON.parse(fs.readFileSync(flags.keypair, 'utf8')))), folder: flags.keys ?? 'demo-keys', out: flags.out ?? path.join(import.meta.dirname, 'devnet.json') });
  },
  new() {
    if (!file) stop(HELP); if (fs.existsSync(file) && fs.readdirSync(file).length) stop(`${file} already has files in it`); const t = examples.find(x => x.id === (flags.template ?? 'vault')) ?? stop(`No template called ${flags.template}`);
    fs.mkdirSync(file, { recursive: true }); fs.writeFileSync(path.join(file, 'program.blood'), t.source); fs.writeFileSync(path.join(file, '.gitignore'), 'build/\n*-program.json\n'); console.log(`Made ${path.join(file, 'program.blood')} from ${t.name}\nNext: blud attack ${path.join(file, 'program.blood')}`);
  },
  async discover() {
    const c = flags.cluster ?? 'devnet', hosts = { devnet: ['', 2, 3, 4, 5], testnet: ['', 2, 3], mainnet: ['', 2, 3, 4, 5] }[c] ?? stop('Use devnet, testnet or mainnet'), domain = c === 'mainnet' ? 'mainnet-beta' : c; let any = false;
    await Promise.all(hosts.map(async n => { const h = `entrypoint${n}.${domain}.solana.com`; try { const r = await echo(h); any = true; console.log(`${h}  you are ${r.ip}, shred version ${r.shred}`); } catch (e) { console.log(`${h}  no answer (${e.code ?? e.message})`); } })); if (!any) process.exitCode = 1;
  }
};
// Signs, sends and waits for transactions that can go in any order. Gives back their ids.
// Public servers sit behind a balancer, so every later request insists on a server that has seen our last transaction.
let seen = 0; const nap = ms => new Promise(r => setTimeout(r, ms));
async function ask(url, method, params) { for (let t = 0; ; t++) try { const p = [...params]; if (seen && /^(getBalance|getAccountInfo|sendTransaction)$/.test(method)) p[1] = { ...p[1], minContextSlot: seen }; return await rpc(url, method, p); } catch (e) { if (t > 14 || !/busy|context slot|Blockhash ?not ?found|too many requests|fetch failed|too long|timed? ?out/i.test(e.message)) throw e; await nap(1500); } }
async function sendAll(url, payer, keys, list, note = '', price = 0) {
  const fee = price ? [{ program: 'ComputeBudget111111111111111111111111111111', accounts: [], data: new Uint8Array([3, ...new Uint8Array(new BigUint64Array([BigInt(price)]).buffer)]) }] : [];
  const { value } = await ask(url, 'getLatestBlockhash', [{ commitment: 'confirmed' }]), txs = await Promise.all(list.map(ix => transaction(payer, [...fee, ...ix], value.blockhash, async (k, m) => keys[k].sign(m)))); let left = txs;
  for (let t = 0; left.length && t < 75; t++) {
    if (t % 5 === 0) for (const x of left) await ask(url, 'sendTransaction', [b64(x.bytes), { encoding: 'base64', preflightCommitment: 'confirmed', skipPreflight: t > 0 }]).catch(e => { if (!/already ?(been )?processed/i.test(e.message)) throw e; });
    await nap(1000); const st = (await ask(url, 'getSignatureStatuses', [left.map(x => x.id)])).value;
    st.forEach((s, i) => { if (s?.err) throw new Error(`Transaction ${left[i].id} failed: ${JSON.stringify(s.err)}`); if (s?.slot) seen = Math.max(seen, s.slot + 1); });
    left = left.filter((_, i) => !/confirmed|finalized/.test(st[i]?.confirmationStatus));
  }
  if (left.length) throw new Error(`Solana didn’t confirm in time. ${note}`); return txs.map(x => x.id);
}
// Solana's IP echo handshake: 4 zero bytes, no ports to test, a newline.
async function echo(host) { const { address: ip } = await dns.lookup(host, 4); return new Promise((ok, no) => { const s = net.connect(8001, ip), got = []; s.setTimeout(5000, () => { s.destroy(); no(new Error('timed out')); }); s.on('error', no); s.on('data', d => got.push(d)); s.on('connect', () => s.write(Buffer.concat([Buffer.alloc(20), Buffer.from('\n')]))); s.on('close', () => { const b = Buffer.concat(got); b.length >= 15 && b[12] === 1 ? ok({ ip: [...b.subarray(8, 12)].join('.'), shred: b.readUInt16LE(13) }) : no(new Error('unexpected answer')); }); }); }
function key(secret) { if (secret.length !== 64) throw new Error('A keypair file holds 64 numbers'); const k = createPrivateKey({ format: 'der', type: 'pkcs8', key: Buffer.concat([Buffer.from('302e020100300506032b657004220420', 'hex'), secret.slice(0, 32)]) }); return { id: b58(secret.slice(32)), secret, sign: m => new Uint8Array(edSign(null, m, k)) }; }
function fresh() { const j = generateKeyPairSync('ed25519').privateKey.export({ format: 'jwk' }); return key(new Uint8Array([...Buffer.from(j.d, 'base64url'), ...Buffer.from(j.x, 'base64url')])); }
export { key, fresh, sendAll };
if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename)) {
  if (!Object.hasOwn(run, cmd ?? '')) stop(HELP);
  try { await run[cmd](); } catch (e) { stop(e instanceof SourceError ? `${file}:${e.line}:${e.col}  ${e.message}` : e.code === 'ENOENT' ? `Can’t find ${e.path}` : e.message); }
}
