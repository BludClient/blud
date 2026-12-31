import { smooth } from './smooth.js';
import { lineChart } from './chart.js';
smooth();
const $ = id => document.getElementById(id), esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]), num = n => n == null ? '–' : Math.round(n).toLocaleString('en'), cut = s => s.length > 14 ? `${s.slice(0, 5)}…${s.slice(-5)}` : s;
// The site's server is asked first. If Solana turns it away, this page asks Solana itself from then on.
let own; const gone = new AbortController(), direct = async k => (await own)[k]();
async function get(k) {
  if (own) return direct(k);
  try { const r = await fetch('api/' + k, { signal: gone.signal }); if (!/json/.test(r.headers.get('content-type') ?? '')) throw new Error('No server'); const j = await r.json(); if (j.error) throw new Error(j.error); return j; }
  catch { own ??= import('./chain.js'); gone.abort(); return direct(k); }
}
let net, nodes = [], metric = 'tps', span = 60, client = '', version = '', shown = 50, paused = false;
/* ---------- chart ---------- */
const METRICS = { tps: ['tx/s', m => m.tps], block: ['tx/block', m => m.block], time: ['ms', m => m.time] };
const plot = lineChart($('chart'), { format: num, ago: (n, short) => n ? short ? `−${n}m` : `${n} min ago` : 'now', changed(i, v) { const n = v.length - 1 - i, u = METRICS[metric][0]; $('read').innerHTML = `<b>${num(v[i])} ${u}</b> <span>${n ? n + ' min ago' : 'now'}</span> <span>min ${num(Math.min(...v))}</span> <span>mean ${num(v.reduce((a, b) => a + b, 0) / v.length)}</span> <span>max ${num(Math.max(...v))}</span>`; } });
const chart = () => net && plot.set(net.minutes.slice(-span).map(METRICS[metric][1]), METRICS[metric][0]);
for (const [id, set] of [['metric', v => { metric = v; }], ['span', v => { span = +v; }]]) $(id).addEventListener('click', e => { const v = e.target.dataset.v; if (!v) return; set(v); for (const b of $(id).children) b.setAttribute('aria-pressed', b === e.target); chart(); });
/* ---------- figures ---------- */
const clock = () => new Date().toISOString().slice(11, 19) + ' UTC', put = (id, v) => { if ($(id).textContent !== v) $(id).textContent = v; }, rows = l => l.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('');
function facts() {
  const e = net.epoch, h = e.hoursLeft, d = Math.floor(h / 24), v = net.validators, m = net.minutes.at(-1);
  tip(net.slot, net.height); put('tps', num(m?.tps)); put('perblock', num(m?.block)); put('slottime', `${num(m?.time)} ms`); put('live', `Updated ${clock()}`);
  $('epoch').innerHTML = `<div class="track" role="img" aria-label="${(e.done * 100).toFixed(1)}% done"><i style="width:${e.done * 100}%"></i></div><dl>${rows([['Epoch', num(e.number)], ['Done', (e.done * 100).toFixed(2) + '%'], ['Slot in epoch', `${num(e.index)} / ${num(e.size)}`], ['Time left', d ? `${d} d ${num(h - d * 24)} h` : h > 1 ? `${num(h)} h` : 'under 1 h'], ['Active stake', num(v.stake) + ' SOL'], ['Voting validators', num(v.voting)], ['Delinquent', `${num(v.delinquent)}, ${(100 * v.delinquentStake / (v.stake + v.delinquentStake)).toFixed(3)}% of stake`], ['Superminority', third()], ['Transactions, all time', num(net.transactions)], ['Server version', esc(net.version)]])}</dl>`;
}
// The fewest validators that together hold over a third of the stake, enough to stop the network.
const third = () => { const s = nodes.map(n => n.stake).sort((a, b) => b - a), all = s.reduce((a, b) => a + b, 0); if (!all) return '–'; let n = 0, sum = 0; while (sum <= all / 3) sum += s[n++]; return `${n} validators`; };
let high = 0; const tip = (slot, height) => { if (slot < high) return; high = slot; put('slot', num(slot)); put('height', num(height)); };
const addr = (s, extra = '') => s ? `<a href="https://solscan.io/account/${esc(s)}" title="${esc(s)}"${extra}>${esc(cut(s))}</a>` : '–';
const blocks = b => { tip(b[0].slot, b[0].height); $('blocks').innerHTML = b.map(x => `<tr><td><a href="https://solscan.io/block/${x.slot}">${num(x.slot)}</a></td><td>${num(x.height)}</td><td title="${esc(x.hash)}">${esc(cut(x.hash))}</td><td>${num(x.transactions)}</td><td>${addr(x.leader)}</td><td>${x.fees == null ? '–' : x.fees.toFixed(5)}</td><td>${Math.max(0, Math.round(Date.now() / 1000 - x.time))} s</td></tr>`).join(''); };
/* ---------- nodes ---------- */
const CLIENTS = { SolanaLabs: 'Solana Labs', JitoLabs: 'Jito' }, nameOf = n => n.client == null || n.client === '' ? 'Unknown' : CLIENTS[n.client] ?? String(n.client).replace(/^Unknown\((\d+)\)$/, 'Unknown ($1)');
const tally = f => [...nodes.reduce((m, n) => m.set(f(n), (m.get(f(n)) ?? 0) + 1), new Map())].sort((a, b) => b[1] - a[1]).slice(0, 10);
const bars = (id, list, on) => { const max = list[0]?.[1] ?? 1; $(id).innerHTML = list.map(([k, n]) => `<button data-k="${esc(k)}" aria-pressed="${k === on}"><span>${esc(k)}</span><b>${num(n)}</b><i style="width:${n / max * 100}%"></i></button>`).join(''); };
function list() {
  const q = $('q').value.trim().toLowerCase(), r = nodes.filter(n => (!client || nameOf(n) === client) && (!version || (n.version ?? 'Unknown') === version) && (!q || [n.id, n.vote, n.gossip, n.version, nameOf(n)].some(x => x?.toLowerCase().includes(q))));
  $('count').textContent = `${num(r.length)} ${r.length === 1 ? 'node' : 'nodes'}`; $('clear').hidden = !(q || client || version); $('more').hidden = r.length <= shown;
  $('nodes').innerHTML = r.slice(0, shown).map(n => `<tr><td><button class="open" data-id="${esc(n.id)}" title="${esc(n.id)}">${esc(cut(n.id))}</button></td><td>${n.stake ? num(n.stake) + ' SOL' : '–'}</td><td>${n.status}</td><td>${esc(nameOf(n))}</td><td>${esc(n.version ?? '–')}</td></tr>`).join('') || '<tr><td colspan="5">No nodes match. Try a shorter search.</td></tr>';
  bars('clients', tally(nameOf), client); bars('versions', tally(n => n.version ?? 'Unknown'), version);
}
$('clients').addEventListener('click', e => { const b = e.target.closest('button'); if (b) { client = client === b.dataset.k ? '' : b.dataset.k; shown = 50; list(); } });
$('versions').addEventListener('click', e => { const b = e.target.closest('button'); if (b) { version = version === b.dataset.k ? '' : b.dataset.k; shown = 50; list(); } });
$('q').addEventListener('input', () => { shown = 50; list(); }); $('clear').addEventListener('click', () => { $('q').value = client = version = ''; list(); $('q').focus(); }); $('more').addEventListener('click', () => { shown += 50; list(); });
$('nodes').addEventListener('click', e => { const n = nodes.find(x => x.id === e.target.dataset?.id); if (!n) return; $('detail').innerHTML = `<h2 id="dname">${esc(cut(n.id))}</h2><dl>${[['Identity', n.id], ['Vote account', n.vote], ['Status', n.status], ['Stake', n.stake ? num(n.stake) + ' SOL' : null], ['Commission', n.commission == null ? null : n.commission + '%'], ['Last vote', n.lastVote && 'Slot ' + num(n.lastVote)], ['Client', nameOf(n)], ['Version', n.version], ['Gossip address', n.gossip], ['Shred version', n.shred]].filter(([, v]) => v != null).map(([k, v]) => `<dt>${k}</dt><dd>${esc(v)}</dd>`).join('')}</dl><form method="dialog"><button class="btn">Close</button></form>`; $('detail').showModal(); });
$('detail').addEventListener('click', e => { if (e.target === $('detail')) $('detail').close(); });
/* ---------- program activity ---------- */
let act, sort = 'units', opened = ''; const short = n => n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1e3 ? Math.round(n / 1e3) + 'k' : num(n);
function programs() {
  if (!act) return; const top = [...act.programs].sort((a, b) => b[sort] - a[sort] || b.calls - a.calls).slice(0, 25), most = Math.max(...top.map(p => p.share)) || 1;
  $('acount').textContent = `Top ${top.length} of ${num(act.total)} programs, read at ${act.at.slice(11, 19)} UTC. Built-in programs such as Vote may not log compute. One busy block can change the order.`;
  $('activity').innerHTML = top.map(p => { const on = p.id === opened; return `<tr><td><button class="open" data-id="${esc(p.id)}" aria-expanded="${on}" title="${esc(p.id)}">${esc(p.name ?? cut(p.id))}</button></td><td>${num(p.calls)}</td><td>${num(p.transactions)}</td><td>${num(p.failed)}</td><td>${p.units ? short(p.units) : 'Not logged'}</td><td class="share"><i style="--w:${p.share / most}"></i>${(p.share * 100).toFixed(1)}%</td></tr>${on ? `<tr class="more"><td colspan="6"><code>${esc(p.id)}</code><button data-copy="${esc(p.id)}">Copy address</button><a href="https://solscan.io/account/${esc(p.id)}">Solscan</a><span>${p.units ? `<b>${num(p.units / p.calls)}</b> compute units per call` : 'No compute logged'}</span><span><b>${(p.failed / p.transactions * 100).toFixed(1)}%</b> of its transactions failed</span></td></tr>` : ''}`; }).join('');
}
const activity = a => {
  act = a; const n = a.slots.length; for (const [id, v, sub] of [['ablocks', num(n), `Latest slot ${num(a.slots.at(-1))}`], ['atx', num(a.transactions), `${(a.failed / a.transactions * 100 || 0).toFixed(1)}% failed`], ['aunits', short(a.units), `${short(a.units / n)} per block`], ['afees', `${a.fees.toFixed(3)} SOL`, 'Base and priority fees']]) $(id).innerHTML = `${v}<small>${sub}</small>`;
  programs();
};
$('activity').addEventListener('click', async e => { const { id, copy } = e.target.dataset; if (id) { opened = opened === id ? '' : id; programs(); $('activity').querySelector(`[data-id="${id}"]`)?.focus(); } if (copy) { try { await navigator.clipboard.writeText(copy); e.target.textContent = 'Copied'; } catch { e.target.textContent = 'Select it to copy'; } } });
$('sort').addEventListener('click', e => { const v = e.target.dataset.v; if (!v) return; sort = v; for (const b of $('sort').children) b.setAttribute('aria-pressed', b === e.target); programs(); });
/* ---------- keeping it live; pauses while the tab is hidden ---------- */
function keep(k, every, draw, fail) { let first = true; (async function loop() { if (!paused && !document.hidden || first) try { draw(await get(k)); first = false; } catch (e) { if (first) fail(e); } setTimeout(loop, every); })(); }
keep('network', 15000, n => { net = n; facts(); chart(); }, e => { $('live').textContent = e.message; });
keep('blocks', 4000, blocks, e => { $('blocks').innerHTML = `<tr><td colspan="7">${esc(e.message)}</td></tr>`; });
keep('nodes', 60000, n => { nodes = n; put('gossip', num(n.filter(x => x.gossip).length)); list(); if (net) facts(); }, e => { $('count').textContent = e.message; });
keep('activity', 60000, activity, e => { $('acount').textContent = e.message; });
$('pause').addEventListener('click', () => { paused = !paused; $('pause').textContent = paused ? 'Resume' : 'Pause'; put('live', paused ? `Paused ${clock()}` : `Updated ${clock()}`); });
