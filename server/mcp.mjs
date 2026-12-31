#!/usr/bin/env node
// Blud for AI agents. The site serves it at /mcp; run this file directly to use it over stdio.
import fs from 'node:fs'; import path from 'node:path'; import readline from 'node:readline'; import { setup, handle } from './tools.mjs'; import { job } from './job.mjs';
setup({ job, index: JSON.parse(fs.readFileSync(new URL('../lander/explore.json', import.meta.url), 'utf8')) }); export { handle };
if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) for await (const line of readline.createInterface({ input: process.stdin })) { if (!line.trim()) continue; let q; try { q = JSON.parse(line); } catch { console.log(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'That isn’t JSON' } })); continue; } handle(q).then(r => r && console.log(JSON.stringify(r))); }
