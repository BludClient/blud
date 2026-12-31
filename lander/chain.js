// Live Solana data through an RPC server, cached so visitors share each request.
// Pages can run this too, when the site's own server can't get through.
import { CLUSTERS, FROM_PAGES, rpc, readProgram } from './solana.js';
const env = globalThis.document ? {} : process.env;
const URLS = { mainnet: env.RPC_MAINNET || (globalThis.document ? FROM_PAGES : CLUSTERS.mainnet), devnet: env.RPC_DEVNET || CLUSTERS.devnet, testnet: CLUSTERS.testnet };
export const urlOf = c => { if (!Object.hasOwn(URLS, c)) throw new Error('Choose mainnet, devnet or testnet'); return URLS[c]; };
// A Helius key is private, so it stays on the server and out of every error. The steady stream of recent blocks
// would use the most credits, so it tries the free server first; everything else tries Helius first.
const helius = c => env.HELIUS_KEY && c !== 'testnet' && `https://${c}.helius-rpc.com/?api-key=${encodeURIComponent(env.HELIUS_KEY.trim())}`;
let leaned = 0; // when Helius last had to stand in for the free server
async function ask(c, method, params, ms) {
  const free = urlOf(c), paid = helius(c); if (!paid) return rpc(free, method, params, ms);
  // a first visitor shouldn't wait for a busy free server, and once it's busy it gets a minute's rest
  const freeFirst = recent.length && Date.now() - leaned > 60000 && c === 'mainnet' && (method === 'getSlot' || method === 'getBlock' && params[1].transactionDetails !== 'full');
  try { return await rpc(freeFirst ? free : paid, method, params, ms); }
  catch (first) { if (freeFirst) leaned = Date.now(); try { return await rpc(freeFirst ? paid : free, method, params, ms); } catch (second) { console.error('Solana:', method, (freeFirst ? second : first).message.replaceAll(env.HELIUS_KEY.trim(), '…')); throw freeFirst ? first : second; } }
}
const held = new Map();
async function cached(k, ms, get) { // old data beats an error for up to 10 more minutes
  const h = held.get(k), now = Date.now(); if (h && now - h.at < ms) return h.value; if (h?.busy) return h.busy;
  const busy = get().then(value => { held.set(k, { at: Date.now(), value }); return value; }, e => { if (h?.value && now - h.at < 6e5) { held.set(k, { value: h.value, at: h.at }); return h.value; } held.delete(k); throw e; });
  held.set(k, { ...h, at: h?.at ?? 0, busy }); if (held.size > 500) held.delete(held.keys().next().value); return busy;
}
const nap = ms => new Promise(r => setTimeout(r, ms));
async function m(method, params, tries = 1) { for (;;) try { return await ask('mainnet', method, params, 30000); } catch (e) { if (--tries < 1 || !/busy/.test(e.message)) throw e; await nap(3000); } }
const sol = n => Math.round(n / 1e9);
export const program = (cluster, id) => cached(`p:${cluster}:${id}`, 5000, () => (urlOf(cluster), readProgram((...a) => ask(cluster, ...a), id)));
export const network = () => cached('net', 28000, async () => {
  const [epoch, samples, votes, version] = await Promise.all([m('getEpochInfo'), m('getRecentPerformanceSamples', [120]), voting(), cached('version', 6e5, () => m('getVersion'))]), live = votes.current, stake = live.reduce((n, v) => n + v.activatedStake, 0), late = votes.delinquent.reduce((n, v) => n + v.activatedStake, 0);
  return { at: new Date().toISOString(), slot: epoch.absoluteSlot, height: epoch.blockHeight, transactions: epoch.transactionCount, version: version['solana-core'], epoch: { number: epoch.epoch, index: epoch.slotIndex, size: epoch.slotsInEpoch, done: epoch.slotIndex / epoch.slotsInEpoch, hoursLeft: (epoch.slotsInEpoch - epoch.slotIndex) / (samples.slice(0, 30).reduce((n, x) => n + x.numSlots, 0) / samples.slice(0, 30).reduce((n, x) => n + x.samplePeriodSecs, 0)) / 3600 }, validators: { voting: live.length, delinquent: votes.delinquent.length, stake: sol(stake), delinquentStake: sol(late) }, minutes: samples.reverse().map(s => ({ slot: s.slot, tps: Math.round(s.numTransactions / s.samplePeriodSecs), block: Math.round(s.numTransactions / s.numSlots), time: Math.round(s.samplePeriodSecs * 1000 / s.numSlots), slots: Math.round(s.numSlots * 60 / s.samplePeriodSecs) })) };
});
const voting = () => cached('votes', 60000, () => m('getVoteAccounts'));
export const nodes = () => cached('nodes', 60000, async () => {
  const [list, votes] = await Promise.all([m('getClusterNodes'), voting()]), by = new Map(); for (const [set, late] of [[votes.current, false], [votes.delinquent, true]]) for (const v of set) by.set(v.nodePubkey, { ...v, late });
  const out = list.map(n => { const v = by.get(n.pubkey); by.delete(n.pubkey); return row(n.pubkey, v, n); }); for (const [k, v] of by) out.push(row(k, v)); return out.sort((a, b) => b.stake - a.stake);
});
const row = (id, v, n) => ({ id, vote: v?.votePubkey ?? null, stake: v ? sol(v.activatedStake) : 0, commission: v?.commission ?? null, lastVote: v?.lastVote ?? null, status: v ? v.late ? 'Delinquent' : 'Voting' : 'Not voting', version: n?.version ?? null, client: n?.clientId ?? null, gossip: n?.gossip ?? null, shred: n?.shredVersion ?? null });
export const validator = async q => { const r = (await nodes()).filter(n => n.id === q || n.vote === q || n.gossip === q); if (!r.length) throw new Error('No node with that address'); return r[0]; };
// Public servers allow about one block download every two seconds, so blocks are sampled at that pace while someone is looking.
let gate = Promise.resolve(); const PACE = Number(env.BLOCK_PACE_MS ?? 2000);
const block = (slot, detail) => { const get = tries => m('getBlock', [slot, { commitment: 'confirmed', transactionDetails: detail, encoding: 'json', rewards: detail !== 'full', maxSupportedTransactionVersion: 1 }], tries); if (detail === 'full' && env.HELIUS_KEY) return get(2); const p = gate.then(() => get(4)); // with a key, whole blocks needn't queue
  gate = p.catch(() => {}).then(() => nap(PACE)); return p; };
const recent = []; let watching = null, asked = 0, first;
async function watch() {
  while (Date.now() - asked < 45000) { try { const slot = await m('getSlot', [{ commitment: 'confirmed' }]) - 1; if (recent[0]?.slot !== slot) { const b = await block(slot, 'signatures'), fee = b.rewards?.find(r => r.rewardType === 'Fee'); recent.unshift({ slot, height: b.blockHeight, time: b.blockTime, transactions: b.signatures.length, leader: fee?.pubkey ?? null, fees: fee ? fee.lamports / 1e9 : null, hash: b.blockhash }); recent.length = Math.min(recent.length, 12); first?.(); } else await nap(500); if (Date.now() - leaned < 60000) await nap(12000); } catch { await nap(1500); } }
  watching = null;
}
export async function blocks() { asked = Date.now(); if (!watching) { if (recent[0] && asked - recent[0].time * 1000 > 60000) recent.length = 0; watching = watch(); } if (!recent.length) await Promise.race([new Promise(r => { first = r; }), nap(15000)]); if (!recent.length) throw new Error('Solana took too long to answer'); return recent; }
const NAMES = { ComputeBudget111111111111111111111111111111: 'Compute Budget', '11111111111111111111111111111111': 'System', Vote111111111111111111111111111111111111111: 'Vote', TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA: 'Token', TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb: 'Token-2022', ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL: 'Associated Token', JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4: 'Jupiter', '675kPX9MHTjS2zt1qfr1NYHuzeLXfQM9H24wFSUt1Mp8': 'Raydium', '6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P': 'Pump.fun', pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA: 'Pump.fun AMM', LBUZKhRxPF3XUpBCjp4YzTKgLccjZhTSDM9YuVaPwxo: 'Meteora DLMM', cpamdpZCGKUy5JxQXB4dcpGPiikHawvSWAd6mEn1sGG: 'Meteora DAMM v2', whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc: 'Orca Whirlpools', CAMMCzo5YL8w4VFF8KVHrK22GGUsp5VTaW7grrKgrWqK: 'Raydium CLMM', CPMMoo8L3F4NbTegBCKVNunggL7H1ZpdTHKxQB5qKP1C: 'Raydium CPMM', PhoeNiXZ8ByJGLkxNfZRnkUfjvmuYqLR89jjFHGqdXY: 'Phoenix', MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr: 'Memo' };
export const activity = () => cached('act', 60000, async () => {
  const top = await m('getSlot', [{ commitment: 'confirmed' }]), slots = (await m('getBlocks', [top - 12, top - 1, { commitment: 'confirmed' }])).slice(-4), all = new Map(), read = []; let transactions = 0, failed = 0, units = 0, fees = 0;
  const of = id => { let o = all.get(id); if (!o) all.set(id, o = { calls: 0, transactions: 0, failed: 0, units: 0 }); return o; };
  for (const slot of slots) { // one at a time: a whole block is about 10 MB
    let b; try { b = await block(slot, 'full'); } catch (e) { if (read.length) break; throw e; } // a busy server still leaves the blocks already read
    read.push(slot); transactions += b.transactions.length;
    for (const { transaction: t, meta } of b.transactions) {
      failed += meta.err ? 1 : 0; units += meta.computeUnitsConsumed ?? 0; fees += meta.fee;
      const keys = [...t.message.accountKeys, ...meta.loadedAddresses?.writable ?? [], ...meta.loadedAddresses?.readonly ?? []], used = new Set(); for (const i of t.message.instructions) { const k = keys[i.programIdIndex]; of(k).calls++; used.add(k); }
      for (const k of used) { of(k).transactions++; if (meta.err) of(k).failed++; }
      let top = null, last = 0; for (const l of meta.logMessages ?? []) { const s = /^Program (\w+) invoke \[1\]/.exec(l); if (s) { top = s[1]; last = 0; } if (!top) continue; const c = /^Program (\w+) consumed (\d+) of/.exec(l); if (c?.[1] === top) last = +c[2]; if (l === `Program ${top} success` || l.startsWith(`Program ${top} failed`)) { if (used.has(top)) of(top).units += last; top = null; } }
    }
  }
  const rows = [...all].map(([id, o]) => ({ id, name: NAMES[id] ?? null, ...o, share: units ? o.units / units : 0 })), by = k => [...rows].sort((a, b) => b[k] - a[k] || b.calls - a.calls).slice(0, 25);
  return { at: new Date().toISOString(), slots: read, transactions, failed, units, fees: fees / 1e9, total: rows.length, programs: [...new Set(['units', 'calls', 'transactions', 'failed'].flatMap(by))].sort((a, b) => b.units - a.units || b.calls - a.calls) };
});
