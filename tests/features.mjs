// Saves which Solana features are switched on right now, so local tests follow the same rules as the real network.
// Run: node tests/features.mjs   (writes tests/mainnet-features.json)
import fs from 'node:fs'; import { rpc, CLUSTERS } from '../lander/solana.js';
const t = await (await fetch('https://raw.githubusercontent.com/anza-xyz/agave/master/feature-set/src/lib.rs')).text(), all = [...t.matchAll(/pub mod (\w+)\s*\{[^}]*?declare_id!\(\s*"(\w+)"/g)].map(m => [m[1], m[2]]), out = {};
for (let i = 0; i < all.length; i += 100) { const { value } = await rpc(CLUSTERS.mainnet, 'getMultipleAccounts', [all.slice(i, i + 100).map(x => x[1]), { encoding: 'base64' }]); value.forEach((a, k) => { if (a && atob(a.data[0]).charCodeAt(0) === 1) out[all[i + k][0]] = all[i + k][1]; }); }
fs.writeFileSync(new URL('mainnet-features.json', import.meta.url), JSON.stringify(out, null, 1) + '\n'); console.log(`${Object.keys(out).length} of ${all.length} features are on`);
