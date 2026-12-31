// The whole of Blud on Cloudflare: pages come from static files, and this answers /api and /mcp.
// One Durable Object holds the live Solana data, so visitors share each request just as they do on the Node server.
import { DurableObject } from 'cloudflare:workers'; import index from '../lander/explore.json';
import * as chain from '../lander/chain.js'; import { setup, handle } from './tools.mjs'; import { answer, check } from './work.mjs'; import * as ca from './ca.mjs'; import { address, b64 } from '../lander/solana.js';
const json = (status, data, extra) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', 'x-content-type-options': 'nosniff', 'cache-control': 'no-store', ...extra } }), nap = ms => new Promise(r => setTimeout(r, ms));
const live = { network: chain.network, nodes: chain.nodes, blocks: chain.blocks, activity: chain.activity, async program(u) { const { bytes, ...p } = await chain.program(u.searchParams.get('cluster') ?? 'devnet', address(u.searchParams.get('id'))); return { ...p, elf: b64(bytes) }; } };
// Cloudflare's clock stands still while code runs, so an attack goes in small batches with a pause to let it move.
async function slow(A, ms) { const end = Date.now() + ms; for (let runs = 100; ; runs += 100) { const r = A.run(ms, runs); if (r.found) return r; await nap(1); if (Date.now() >= end) return {}; } }

export class Blud extends DurableObject {
  hits = new Map();
  constructor(state, env) { super(state, env); state.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong')); setup({ index, job: async (kind, data) => { const n = Math.floor(Math.random() * 8), r = await env.BLUD.get(env.BLUD.idFromName('job' + n)).work(kind, { ...data, source: check(data.source) }); if (r.internal) throw new Error('Blud hit a problem with this program'); return r; } }); }
  async work(kind, data) { return JSON.parse(JSON.stringify(await answer(kind, { ...data, slow }))); }
  limit(ip, kind, max) { const k = kind + ip, now = Date.now(), h = this.hits.get(k); if (!h || now - h.at > 60000) { if (this.hits.size > 20000) this.hits.clear(); this.hits.set(k, { at: now, n: 1 }); return true; } return ++h.n <= max; }
  webSocketMessage() {} webSocketClose(s, code) { try { s.close(code === 1005 || code === 1006 ? 1000 : code); } catch { /* closed */ } }
  async fetch(q) {
    const u = new URL(q.url), ip = q.headers.get('cf-connecting-ip') ?? '', k = u.pathname.slice(5);
    if (!this.limit(ip, 'all', 600)) return json(429, { error: 'Too many requests. Wait a minute' });
    const read = async max => { if (Number(q.headers.get('content-length')) > max) return null; const t = await q.text(); return t.length > max ? null : t; };
    if (u.pathname === '/mcp') {
      if (q.method !== 'POST') return json(405, { error: 'Send JSON-RPC messages with POST' }, { allow: 'POST' }); const t = await read(327680); if (t === null) return json(413, { error: 'That is too big' });
      let m; try { m = JSON.parse(t); } catch { return json(400, { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'That isn’t JSON' } }); } const a = await handle(m, () => this.limit(ip, 'job', 30)); return a ? json(200, a) : new Response(null, { status: 202 });
    }
    if (k === 'ca/live') { // open pages wait here and hear about a change at once
      if (q.headers.get('upgrade') !== 'websocket') return json(426, { error: 'Connect with a WebSocket' }); const [page, here] = Object.values(new WebSocketPair());
      this.ctx.acceptWebSocket(here); here.send(JSON.stringify({ ca: (await this.ctx.storage.get('ca'))?.ca ?? '' })); return new Response(null, { status: 101, webSocket: page });
    }
    if (k === 'ca') {
      const last = await this.ctx.storage.get('ca'), owner = ca.admin(this.env); if (q.method === 'GET') return json(200, { ca: last?.ca ?? '', now: Date.now(), admin: owner });
      if (q.method !== 'POST') return json(405, { error: 'Not allowed' }); if (!/^application\/json/.test(q.headers.get('content-type') ?? '')) return json(415, { error: 'Send JSON' }); if (!this.limit(ip, 'ca', 20)) return json(429, { error: 'Too many tries. Wait a minute' });
      const t = await read(2048); if (t === null) return json(413, { error: 'That is too big' });
      try { const next = await this.ctx.blockConcurrencyWhile(async () => { try { const n = await ca.change(t, await this.ctx.storage.get('ca'), owner); await this.ctx.storage.put('ca', n); return n; } catch (e) { return e; } }); if (next instanceof Error) throw next;
        for (const s of this.ctx.getWebSockets()) try { s.send(JSON.stringify({ ca: next.ca })); } catch { /* it left */ } return json(200, { ca: next.ca }); } catch (e) { if (!e.status) throw e; return json(e.status, { error: e.message }); }
    }
    if (k === 'submit') {
      if (q.method !== 'POST') return json(405, { error: 'Use POST' }); if (!/^application\/json/.test(q.headers.get('content-type') ?? '')) return json(415, { error: 'Send JSON' }); if (!this.limit(ip, 'sub', 5)) return json(429, { error: 'Too many entries. Wait a minute' });
      const t = await read(8192); if (t === null) return json(413, { error: 'That is too big' }); let d; try { d = JSON.parse(t); } catch { return json(400, { error: 'Send JSON' }); } const s = (f, n) => String(d?.[f] ?? '').trim().slice(0, n), name = s('name', 80), url = s('url', 300), about = s('about', 400);
      if (!name || !about || !/^https:\/\/[^\s/]+\.[^\s]+$/.test(url)) return json(400, { error: 'Give a name, a description and a link that starts with https://' });
      const db = this.ctx.storage.sql; db.exec('CREATE TABLE IF NOT EXISTS suggestions (at TEXT, name TEXT, url TEXT, about TEXT)'); if (db.exec('SELECT count(*) AS n FROM suggestions').one().n >= 5000) return json(503, { error: 'Too many entries are waiting for review' }); db.exec('INSERT INTO suggestions VALUES (?, ?, ?, ?)', new Date().toISOString(), name, url, about); return json(200, { ok: true });
    }
    if (q.method !== 'GET' && q.method !== 'HEAD') return json(405, { error: 'Not allowed' }); if (!Object.hasOwn(live, k)) return json(404, { error: 'Not found' });
    try { return json(200, await live[k](u)); } catch (e) { return json(502, { error: e.name === 'TimeoutError' ? 'Solana took too long to answer' : e.message }); }
  }
}
export default {
  async fetch(q, env) {
    const u = new URL(q.url);
    if (u.pathname !== '/mcp' && !u.pathname.startsWith('/api/')) return env.ASSETS.fetch(q);
    try { return await env.BLUD.get(env.BLUD.idFromName('main')).fetch(q); } catch (e) { console.error(e); return json(500, { error: 'Something went wrong' }); }
  }
};
