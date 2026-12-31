// The parts of Solana that Blud needs: addresses, transactions, program accounts and deploys.
const ABC = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
export function b58(bytes) { let n = 0n, s = ''; for (const b of bytes) n = n * 256n + BigInt(b); for (; n; n /= 58n) s = ABC[Number(n % 58n)] + s; for (const b of bytes) { if (b) break; s = '1' + s; } return s; }
export function unb58(s) { let n = 0n; for (const c of s) { const i = ABC.indexOf(c); if (i < 0) throw new Error('That isn’t a Solana address'); n = n * 58n + BigInt(i); } const out = []; for (; n; n >>= 8n) out.unshift(Number(n & 255n)); for (const c of s) { if (c !== '1') break; out.unshift(0); } return new Uint8Array(out); }
export function address(s) { s = String(s ?? '').trim(); if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(s) || unb58(s).length !== 32) throw new Error('That isn’t a Solana address'); return s; }
export const LOADER = 'BPFLoaderUpgradeab1e11111111111111111111111', SYSTEM = '11111111111111111111111111111111', RENT = 'SysvarRent111111111111111111111111111111111', CLOCK = 'SysvarC1ock11111111111111111111111111111111';
export const FROM_PAGES = 'https://solana-rpc.publicnode.com'; // mainnet for web pages; Solana's own server refuses them
export const CLUSTERS = { devnet: 'https://api.devnet.solana.com', testnet: 'https://api.testnet.solana.com', mainnet: 'https://api.mainnet-beta.solana.com', localnet: 'http://127.0.0.1:8899' };
const cat = (...a) => { const o = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let i = 0; for (const x of a) { o.set(x, i); i += x.length; } return o; };
const num = (v, n) => { const o = new Uint8Array(n); v = BigInt(v); for (let i = 0; i < n; i++, v >>= 8n) o[i] = Number(v & 255n); return o; };
const sha = async b => new Uint8Array(await crypto.subtle.digest('SHA-256', b)), utf = s => new TextEncoder().encode(s);
export const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
export const b64 = b => { let s = ''; for (const x of b) s += String.fromCharCode(x); return btoa(s); };

export async function rpc(url, method, params = [], ms = 15000) {
  const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }), signal: AbortSignal.timeout(ms) });
  if (r.status === 429) throw new Error('The Solana server is busy. Try again in a moment');
  const j = await r.json().catch(() => null); if (!j) throw new Error(`The Solana server answered ${r.status}`); if (j.error) throw new Error(j.error.message + (j.error.data?.err ? `: ${JSON.stringify(j.error.data.err)}` : '')); // the reason often comes separately
  return j.result;
}

/* Program addresses must not lie on the ed25519 curve. */
const Q = (1n << 255n) - 19n, mod = x => ((x % Q) + Q) % Q, pow = (b, e) => { let r = 1n; for (b = mod(b); e; e >>= 1n) { if (e & 1n) r = r * b % Q; b = b * b % Q; } return r; }, D = mod(-121665n * pow(121666n, Q - 2n));
export function onCurve(bytes) { let y = 0n; for (let i = 31; i >= 0; i--) y = y << 8n | BigInt(i === 31 ? bytes[i] & 127 : bytes[i]); y = mod(y); const x2 = mod((y * y - 1n) * pow(D * y * y + 1n, Q - 2n)); return x2 === 0n || pow(x2, (Q - 1n) / 2n) === 1n; }
export async function derive(seeds, program) { for (let bump = 255; bump >= 0; bump--) { const h = await sha(cat(...seeds, new Uint8Array([bump]), unb58(program), utf('ProgramDerivedAddress'))); if (!onCurve(h)) return b58(h); } throw new Error('No address found'); }

/* What is deployed at an address. */
export async function readProgram(url, id) {
  id = address(id); const send = typeof url === 'function' ? url : (...a) => rpc(url, ...a), get = async a => (await send('getAccountInfo', [a, { encoding: 'base64', commitment: 'confirmed' }])).value;
  const a = await get(id); if (!a) throw new Error('Nothing exists at that address on this cluster'); if (!a.executable) throw new Error('That address isn’t a program');
  const d = unb64(a.data[0]);
  if (a.owner !== LOADER) return { id, loader: a.owner, authority: null, upgradeable: false, bytes: d };
  const home = b58(d.slice(4, 36)), p = await get(home); if (!p) throw new Error('This program was closed');
  const b = unb64(p.data[0]), v = new DataView(b.buffer);
  return { id, loader: a.owner, home, slot: Number(v.getBigUint64(4, true)), upgradeable: b[12] === 1, authority: b[12] === 1 ? b58(b.slice(13, 45)) : null, bytes: b.slice(45) };
}
// Loaders keep spare zeros after a program, so only trailing zeros may differ.
export function compareBytes(local, chain) {
  let first = -1; for (let i = 0; i < local.length; i++) if (local[i] !== chain[i]) { first = i; break; }
  if (first < 0) for (let i = local.length; i < chain.length; i++) if (chain[i]) { first = i; break; }
  let used = chain.length; while (used && !chain[used - 1]) used--;
  return { match: first < 0, first, local: local.length, chain: first < 0 ? local.length : used };
}

/* Transactions, in the original format every wallet accepts. */
const short = n => { const o = []; do { o.push(n & 127 | (n > 127 ? 128 : 0)); n >>= 7; } while (n); return new Uint8Array(o); };
export function message(payer, ixs, blockhash) {
  const m = new Map([[payer, { s: true, w: true }]]); for (const x of ixs) { for (const k of x.accounts) { const o = m.get(k.key) ?? { s: false, w: false }; m.set(k.key, { s: o.s || !!k.signer, w: o.w || !!k.writable }); } if (!m.has(x.program)) m.set(x.program, { s: false, w: false }); }
  const keys = [...m].map(([k, v], i) => ({ k, ...v, i })).sort((a, b) => (b.s - a.s) || (b.w - a.w) || a.i - b.i), at = k => keys.findIndex(x => x.k === k), n = f => keys.filter(f).length;
  return { signers: keys.filter(x => x.s).map(x => x.k), bytes: cat(new Uint8Array([n(x => x.s), n(x => x.s && !x.w), n(x => !x.s && !x.w)]), short(keys.length), ...keys.map(x => unb58(x.k)), unb58(blockhash), short(ixs.length), ...ixs.map(x => cat(new Uint8Array([at(x.program)]), short(x.accounts.length), new Uint8Array(x.accounts.map(k => at(k.key))), short(x.data.length), x.data))) };
}
export async function transaction(payer, ixs, blockhash, sign) { const m = message(payer, ixs, blockhash), sigs = []; for (const k of m.signers) sigs.push(await sign(k, m.bytes)); return { id: b58(sigs[0]), bytes: cat(short(sigs.length), ...sigs, m.bytes) }; }
export const createAccount = (from, to, lamports, space, owner) => ({ program: SYSTEM, accounts: [{ key: from, signer: true, writable: true }, { key: to, signer: true, writable: true }], data: cat(num(0, 4), num(lamports, 8), num(space, 8), unb58(owner)) });
let perByte = 6960; export const setRent = n => { perByte = n; }; // clusters can charge less than this default
export const rent = bytes => (128 + bytes) * perByte;

// Solana resizes a program when it's upgraded, so there is no need to pay for spare room.
// Three stages: make a buffer, fill it, then turn it into a program (or upgrade one).
export async function deployPlan({ payer, buffer, program, elf, upgrade = false }) {
  const S = (key, writable = false) => ({ key, signer: true, writable }), W = key => ({ key, writable: true }), R = key => ({ key }), writes = [], room = elf.length, home = await derive([unb58(program)], LOADER);
  for (let i = 0; i < elf.length; i += 900) { const part = elf.slice(i, i + 900); writes.push([{ program: LOADER, accounts: [W(buffer), S(payer)], data: cat(num(1, 4), num(i, 4), num(part.length, 8), part) }]); }
  const open = [createAccount(payer, buffer, rent(37 + elf.length), 37 + elf.length, LOADER), { program: LOADER, accounts: [W(buffer), R(payer)], data: num(0, 4) }];
  const finish = upgrade ? [{ program: LOADER, accounts: [W(home), W(program), W(buffer), W(payer), R(RENT), R(CLOCK), S(payer)], data: num(3, 4) }]
    : [createAccount(payer, program, rent(36), 36, LOADER), { program: LOADER, accounts: [S(payer, true), W(home), W(program), W(buffer), R(RENT), R(CLOCK), R(SYSTEM), S(payer)], data: cat(num(2, 4), num(room, 8)) }];
  return { open, writes, finish, home, lamports: upgrade ? 0 : rent(45 + room) + rent(36), fees: 5000 * (writes.length + 5), needs: rent(37 + elf.length) + (upgrade ? 0 : rent(45 + room) + rent(36)) };
}
