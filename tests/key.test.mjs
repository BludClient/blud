// The private Solana key: used first, backed up, and never shown.
import test from 'node:test'; import assert from 'node:assert/strict';
process.env.HELIUS_KEY = ' secret-key\n'; process.env.BLOCK_PACE_MS = '0'; process.env.RPC_MAINNET = 'https://free.test'; test.after(() => setTimeout(() => process.exit(), 500)); // the block reader keeps going for a while
const { program, network, activity, blocks } = await import('../lander/chain.js'), ID = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
const TX = { transaction: { message: { accountKeys: ['payer', ID], instructions: [{ programIdIndex: 1 }, { programIdIndex: 1 }] } }, meta: { err: { x: 1 }, fee: 5000, computeUnitsConsumed: 500, logMessages: [`Program ${ID} invoke [1]`, `Program Inner invoke [2]`, 'Program Inner consumed 99 of 200 compute units', 'Program Inner success', `Program ${ID} consumed 300 of 1000 compute units`, `Program ${ID} success`, `Program ${ID} invoke [1]`, `Program ${ID} consumed 100 of 700 compute units`, `Program ${ID} failed: custom program error: 0x1`] } };
let seen = [], down = []; const logs = []; console.error = (...a) => logs.push(a.join(' '));
globalThis.fetch = async (url, o) => {
  const paid = url.includes('helius'), { method } = JSON.parse(o.body); seen.push(`${paid ? new URL(url).host.split('.')[0] : 'free'} ${method}`); if (paid) assert.ok(url.endsWith('?api-key=secret-key'));
  if (down.includes(paid ? 'paid' : 'free')) return new Response(JSON.stringify({ error: { message: `bad key ${url}` } }));
  const a = { executable: true, owner: 'BPFLoader2111111111111111111111111111111111', data: ['AAAA', 'base64'] };
  return new Response(JSON.stringify({ result: { getAccountInfo: { value: a }, getSlot: 100, getBlocks: [97, 98], getBlock: { transactions: [TX], signatures: [], blockTime: Date.now() / 1000 } }[method] }));
};
test('lookups use the key, on the right network', async () => { await program('devnet', ID); await program('mainnet', ID); assert.deepEqual(seen, ['devnet getAccountInfo', 'mainnet getAccountInfo']); });
test('testnet never gets the key', async () => { seen = []; await program('testnet', ID); assert.deepEqual(seen, ['free getAccountInfo']); });
test('program activity reads whole blocks with the key', async () => { seen = []; await activity(); assert.deepEqual(seen, ['mainnet getSlot', 'mainnet getBlocks', 'mainnet getBlock', 'mainnet getBlock']); });
test('activity counts failures, fees and compute', async () => { down = []; const a = await activity(); assert.deepEqual([a.transactions, a.failed, a.units, a.total], [2, 2, 1000, 1]); assert.deepEqual(a.programs[0], { id: ID, name: 'Token', calls: 4, transactions: 2, failed: 2, units: 800, share: .8 }); });
test('a failing key falls back', async () => { seen = []; down = ['paid']; await program('mainnet', '11111111111111111111111111111112'); assert.deepEqual(seen, ['mainnet getAccountInfo', 'free getAccountInfo']); });
test('errors and logs never show the key', async () => { down = ['paid', 'free']; await assert.rejects(network(), e => !e.message.includes('secret-key')); assert.ok(logs.length && !logs.join().includes('secret-key')); });
test('an unknown network is refused', async () => { await assert.rejects(async () => program('moon', ID), /Choose/); });
test('the first block comes from the key, later ones try the free server', async () => { seen = []; down = []; await blocks(); for (let i = 0; i < 50 && seen.length < 4; i++) await new Promise(r => setTimeout(r, 20)); assert.deepEqual(seen.slice(0, 3), ['mainnet getSlot', 'mainnet getBlock', 'free getSlot']); down = ['free']; for (let i = 0; i < 100 && !seen.slice(3).includes('mainnet getSlot'); i++) await new Promise(r => setTimeout(r, 20)); assert.ok(seen.slice(3).includes('mainnet getSlot')); });
