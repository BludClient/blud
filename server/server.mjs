// The whole of Blud on one port: pages, live data and the MCP server. Run: node server/server.mjs
// Settings: PORT, HOST, RPC_MAINNET, RPC_DEVNET, and TRUST_PROXY=1 behind a proxy that sets X-Forwarded-For.
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import zlib from 'node:zlib'; import { promisify } from 'node:util';
import { handle } from './mcp.mjs'; import * as chain from '../lander/chain.js'; import { address, b64 } from '../lander/solana.js'; import * as ca from './ca.mjs';
const root = path.resolve(import.meta.dirname, '../lander'), store = path.resolve(import.meta.dirname, '../data'), gzip = promisify(zlib.gzip), TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.png': 'image/png' };
const hits = new Map(), limit = (ip, kind, max) => { const k = kind + ip, now = Date.now(), h = hits.get(k); if (!h || now - h.at > 60000) { if (hits.size > 20000) hits.clear(); hits.set(k, { at: now, n: 1 }); return true; } return ++h.n <= max; };
const body = (q, max) => new Promise((ok, no) => { const a = []; let n = 0; q.on('data', d => { n += d.length; if (n > max) { no(Object.assign(new Error('That is too big'), { status: 413 })); q.resume(); } else a.push(d); }).on('end', () => ok(Buffer.concat(a).toString('utf8'))).on('error', no); });
const api = {
  network: chain.network, nodes: chain.nodes, blocks: chain.blocks, activity: chain.activity,
  async program(u) { const { bytes, ...p } = await chain.program(u.searchParams.get('cluster') ?? 'devnet', address(u.searchParams.get('id'))); return { ...p, elf: b64(bytes) }; }
};
export const server = http.createServer(async (q, r) => {
  const send = async (status, data, type = 'application/json', extra = {}) => { let b = Buffer.isBuffer(data) ? data : Buffer.from(typeof data === 'string' ? data : JSON.stringify(data)); const h = { 'content-type': type, 'x-content-type-options': 'nosniff', 'referrer-policy': 'strict-origin-when-cross-origin', ...extra }; if (b.length > 1400 && /\bgzip\b/.test(q.headers['accept-encoding'] ?? '')) { b = await gzip(b); h['content-encoding'] = 'gzip'; h.vary = 'accept-encoding'; } h['content-length'] = b.length; r.writeHead(status, h); r.end(q.method === 'HEAD' ? undefined : b); };
  try {
    const u = new URL(q.url, 'http://x'), ip = process.env.TRUST_PROXY && q.headers['x-forwarded-for'] ? q.headers['x-forwarded-for'].split(',').at(-1).trim() : q.socket.remoteAddress;
    if (!limit(ip, 'all', 600)) return await send(429, { error: 'Too many requests. Wait a minute' });
    if (u.pathname === '/mcp') { if (q.method !== 'POST') return await send(405, { error: 'Send JSON-RPC messages with POST' }, undefined, { allow: 'POST' }); let m; try { m = JSON.parse(await body(q, 327680)); } catch (e) { if (e.status) throw e; return await send(400, { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'That isn’t JSON' } }); } const a = await handle(m, () => limit(ip, 'job', 30)); if (!a) { r.writeHead(202); return r.end(); } return await send(200, a); }
    if (u.pathname === '/api/ca') { // this server has no live connection, so open pages ask again now and then
      const f = path.join(store, 'ca.json'), saved = () => fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : null, owner = ca.admin(process.env); if (q.method === 'GET') return await send(200, { ca: saved()?.ca ?? '', now: Date.now(), admin: owner }, undefined, { 'cache-control': 'no-store' });
      if (q.method !== 'POST') return await send(405, { error: 'Not allowed' }); if (!/^application\/json/.test(q.headers['content-type'] ?? '')) return await send(415, { error: 'Send JSON' }); if (!limit(ip, 'ca', 20)) return await send(429, { error: 'Too many tries. Wait a minute' });
      const t = await body(q, 2048), next = await ca.change(t, saved(), owner); if (next.time <= (saved()?.time ?? 0)) return await send(401, { error: 'That signature is too old. Sign again' }); fs.mkdirSync(store, { recursive: true }); fs.writeFileSync(f, JSON.stringify(next)); return await send(200, { ca: next.ca });
    }
    if (u.pathname === '/api/submit') {
      if (q.method !== 'POST') return await send(405, { error: 'Use POST' }); if (!/^application\/json/.test(q.headers['content-type'] ?? '')) return await send(415, { error: 'Send JSON' }); if (!limit(ip, 'sub', 5)) return await send(429, { error: 'Too many entries. Wait a minute' });
      let d; try { d = JSON.parse(await body(q, 8192)); } catch (e) { if (e.status) throw e; return await send(400, { error: 'Send JSON' }); } const s = (k, n) => String(d?.[k] ?? '').trim().slice(0, n), e = { name: s('name', 80), url: s('url', 300), about: s('about', 400), at: new Date().toISOString() };
      if (!e.name || !e.about || !/^https:\/\/[^\s/]+\.[^\s]+$/.test(e.url)) return await send(400, { error: 'Give a name, a description and a link that starts with https://' });
      const f = path.join(store, 'submissions.jsonl'); fs.mkdirSync(store, { recursive: true }); if (fs.existsSync(f) && fs.statSync(f).size > 5e6) return await send(503, { error: 'Too many entries are waiting for review' }); fs.appendFileSync(f, JSON.stringify(e) + '\n'); return await send(200, { ok: true });
    }
    if (q.method !== 'GET' && q.method !== 'HEAD') return await send(405, { error: 'Not allowed' });
    if (u.pathname.startsWith('/api/')) { const k = u.pathname.slice(5); if (!Object.hasOwn(api, k)) return await send(404, { error: 'Not found' }); try { return await send(200, await api[k](u), undefined, { 'cache-control': 'no-store' }); } catch (e) { return await send(502, { error: e.name === 'TimeoutError' ? 'Solana took too long to answer' : e.message }); } }
    let p; try { p = decodeURIComponent(u.pathname); } catch { return await send(400, 'Bad address', 'text/plain'); } const f = path.resolve(root, '.' + (p.endsWith('/') ? p + 'index.html' : /^\/[a-z]+$/.test(p) ? p + '.html' : p)), type = TYPES[path.extname(f)];
    if (!f.startsWith(root + path.sep) || /(^|[\\/])\.|demo-keys|-program\.json$|keypair|wallet|payer\.json$|id\.json$/i.test(path.relative(root, f)) || !type || !fs.existsSync(f)) return await send(404, 'Page not found', 'text/plain'); await send(200, fs.readFileSync(f), type, { 'cache-control': 'no-cache' });
  } catch (e) { if (!r.headersSent) await send(e.status ?? 500, { error: e.status ? e.message : 'Something went wrong' }); if (!e.status) console.error(e); }
});
if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) { const port = Number(process.env.PORT ?? 4180), host = process.env.HOST ?? '127.0.0.1'; server.listen(port, host, () => console.log(`Blud is at http://${host === '127.0.0.1' ? 'localhost' : host}:${port}`)); }
