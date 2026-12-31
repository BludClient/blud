// The private Solana key: used first, backed up, and never shown.
import test from 'node:test'; import assert from 'node:assert/strict';
process.env.HELIUS_KEY = ' secret-key\n'; process.env.BLOCK_PACE_MS = '0'; process.env.RPC_MAINNET = 'https://free.test';
const { program, network, activity } = await import('../lander/chain.js'), ID = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
let seen = [], down = []; const logs = []; console.error = (...a) => logs.push(a.join(' '));
globalThis.fetch = async (url, o) => {
  const paid = url.includes('helius'), { method } = JSON.parse(o.body); seen.push(`${paid ? new URL(url).host.split('.')[0] : 'free'} ${method}`); if (paid) assert.ok(url.endsWith('?api-key=secret-key'));
  if (down.includes(paid ? 'paid' : 'free')) return new Response(JSON.stringify({ error: { message: `bad key ${url}` } }));
  const a = { executable: true, owner: 'BPFLoader2111111111111111111111111111111111', data: ['AAAA', 'base64'] };
  return new Response(JSON.stringify({ result: { getAccountInfo: { value: a }, getSlot: 100, getBlocks: [97, 98], getBlock: { transactions: [] } }[method] }));
};
test('lookups use the key, on the right network', async () => { await program('devnet', ID); await program('mainnet', ID); assert.deepEqual(seen, ['devnet getAccountInfo', 'mainnet getAccountInfo']); });
test('testnet never gets the key', async () => { seen = []; await program('testnet', ID); assert.deepEqual(seen, ['free getAccountInfo']); });
test('block downloads try the free server first, then the key', async () => { seen = []; down = ['free']; await activity(); assert.deepEqual(seen, ['mainnet getSlot', 'free getBlocks', 'mainnet getBlocks', 'free getBlock', 'mainnet getBlock', 'free getBlock', 'mainnet getBlock']); });
test('a failing key falls back', async () => { seen = []; down = ['paid']; await program('mainnet', '11111111111111111111111111111112'); assert.deepEqual(seen, ['mainnet getAccountInfo', 'free getAccountInfo']); });
test('errors and logs never show the key', async () => { down = ['paid', 'free']; await assert.rejects(network(), e => !e.message.includes('secret-key')); assert.ok(logs.length && !logs.join().includes('secret-key')); });
test('an unknown network is refused', async () => { await assert.rejects(async () => program('moon', ID), /Choose/); });
