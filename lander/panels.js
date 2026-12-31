// The compiler's other tabs: the built program, its client, verifying and deploying.
import { build, sha256 } from './codegen.js'; import { glide } from './smooth.js'; import { makeClient } from './client.js';
import { CLUSTERS, rpc, readProgram, compareBytes, deployPlan, address, unb64, b64 } from './solana.js';
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]), num = n => n.toLocaleString('en');
const WEB3 = 'https://cdn.jsdelivr.net/npm/@solana/web3.js@1.98.4/lib/index.iife.min.js', HASH = 'sha384-I45YF+S0YGWIolUyTksLk9TNtTqaDgZg8e6T1OoBoJvvFmphqYNIPZw3Kl0TkZNN';
const link = id => `<a href="https://explorer.solana.com/address/${id}?cluster=devnet">${id}</a>`;
// The site's own server reads programs for us; without one, or when Solana turns it away, devnet can be asked directly.
async function deployed(id, cluster) {
  let r; try { r = await fetch(`api/program?cluster=${cluster}&id=${encodeURIComponent(id)}`); } catch { r = null; }
  if (r && /json/.test(r.headers.get('content-type') ?? '')) { const j = await r.json(); if (!j.error) return { ...j, bytes: unb64(j.elf) }; if (cluster === 'mainnet' || !/blocked|busy|too long/i.test(j.error)) throw new Error(j.error); }
  if (cluster === 'mainnet') throw new Error('Mainnet can’t be read from this copy of Blud'); try { return await readProgram(CLUSTERS[cluster], id); } catch (e) { throw /fetch|network/i.test(e.message) ? new Error('This page can’t reach Solana. It needs the full site') : e; }
}
export function panels({ source, name, el, pick }) {
  let view = 'attack', guard = false, B, turn = 0, busy = false; const f = { id: '', cluster: 'devnet', upgrade: '' };
  const $ = id => el.querySelector('#' + id);
  const make = () => { try { return B = build(source(), { guard }); } catch (e) { B = null; if (e.line === undefined) throw e; el.innerHTML = `<h2>Fix the error first</h2><p class="sub">Line ${e.line}: ${esc(e.message)}</p>`; return null; } };
  const lock = `<label class="tick"><input type="checkbox" id="guard"> Enforce the rule on chain</label>`;
  // Four ways to look at the same program.
  const SHEETS = { asm: 'Assembly', hex: 'Hex', memory: 'State memory', functions: 'Functions' }, h2 = n => n.toString(16).padStart(2, '0'), bytes = (o, n) => [...B.text.subarray(o, o + n)].map(h2).join(' ');
  const sheets = {
    asm: () => `<p class="fine">Click an instruction to see the line of Blood that made it, or put the cursor on a line to see its instructions.</p><div class="asm grid" tabindex="0" aria-label="Assembly">${B.rows.map(r => `${r.name ? `<b>${esc(r.name)}</b>` : ''}<p data-line="${r.line}"><i>${String(r.i).padStart(4, '0')}</i><u>${bytes(r.i * 8, 8)}</u><s>${r.label ?? ''}</s><span>${esc(r.text)}</span></p>`).join('')}</div>`,
    hex: () => { const e = B.elf, out = []; for (let i = 0; i < Math.min(e.length, 16384); i += 16) { const c = e.subarray(i, i + 16); out.push(`${i.toString(16).padStart(6, '0')}  ${[...c].map(h2).join(' ').padEnd(47)}  ${[...c].map(x => x > 31 && x < 127 ? String.fromCharCode(x) : '.').join('')}`); } return `<p class="fine">The whole ELF file${e.length > 16384 ? ', first 16 KB' : ''}. Code starts at byte 78 (hex).</p><pre class="asm" tabindex="0" aria-label="Hex dump">${esc(out.join('\n'))}</pre>`; },
    memory: () => `<p class="fine">Account 0, ${num(B.space)} bytes, little-endian.</p><div class="scroll"><table><thead><tr><th>Field</th><th>Type</th><th>Offset</th><th>Bytes</th></tr></thead><tbody>${B.map.map(m => `<tr><td><code>${esc(m.name)}</code></td><td><code>${esc(m.type)}</code></td><td>${m.at}</td><td>${m.size}</td></tr>`).join('')}</tbody></table></div>`,
    functions: () => { const at = B.rows.filter(r => r.name); return `<p class="fine">Where each function starts, and how much of the program it takes.</p><div class="scroll"><table><thead><tr><th>Function</th><th>Starts at</th><th>Instructions</th><th>Share</th></tr></thead><tbody>${at.map((r, i) => { const n = (at[i + 1]?.i ?? B.instructions) - r.i; return `<tr><td><code>${esc(r.name)}</code></td><td>${num(r.i)}</td><td>${num(n)}</td><td>${(n / B.instructions * 100).toFixed(1)}%</td></tr>`; }).join('')}</tbody></table></div>`; }
  };
  let sheet = 'asm', line = 0;
  function mark(n, go) { line = n; const g = el.querySelector('.grid'); if (!g) return; let first; for (const p of g.querySelectorAll('p')) { const on = !!n && +p.dataset.line === n; if (on) first ??= p; p.classList.toggle('on', on); } if (go && first) glide(g, first.offsetTop - g.clientHeight / 3); }
  const views = {
    async program(t) {
      const hash = await sha256(B.elf); if (t !== turn) return;
      el.innerHTML = `<h2>${esc(name())}.so</h2><dl class="strip">${[['Instructions', num(B.instructions)], ['File size', num(B.elf.length) + ' B'], ['State account', num(B.space) + ' B'], ['Format', 'sBPF v3']].map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>
        <p class="hash"><b>SHA-256</b><code>${hash}</code></p>${lock}<div class="acts"><button class="main" id="save">Download .so</button><button data-copy="idl">Copy IDL</button><button data-copy="asm">Copy assembly</button></div>
        <div class="seg" id="seg">${Object.entries(SHEETS).map(([k, n]) => `<button data-sheet="${k}" aria-pressed="${k === sheet}">${n}</button>`).join('')}</div><div id="sheet">${sheets[sheet]()}</div>`; mark(line);
      $('save').onclick = () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([B.elf])); a.download = name() + '.so'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); };
    },
    client() { el.innerHTML = `<h2>TypeScript client</h2><p class="sub">Builds every transaction and reads the state. It needs only @solana/web3.js.</p><div class="acts"><button class="main" data-copy="client">Copy client</button></div><pre class="asm" tabindex="0" aria-label="Client code">${esc(makeClient(B.idl))}</pre>`; },
    verify() {
      el.innerHTML = `<h2>Is this what’s deployed?</h2><p class="sub">Compares every byte of your compiled program with one on Solana.</p><form id="vf"><label for="vid">Program address</label><input id="vid" value="${esc(f.id)}" autocomplete="off" spellcheck="false" required><label for="vc">Cluster</label><select id="vc">${['devnet', 'mainnet', 'testnet'].map(c => `<option${c === f.cluster ? ' selected' : ''}>${c}</option>`).join('')}</select>${lock}<button class="btn">Compare</button></form><div id="vr" role="status"></div>`;
      $('vid').oninput = e => { f.id = e.target.value; }; $('vc').onchange = e => { f.cluster = e.target.value; };
      $('vf').onsubmit = async e => {
        e.preventDefault(); const t = turn, b = B; $('vr').innerHTML = '<p class="sub">Reading the program</p>'; let h;
        try { const p = await deployed(address(f.id), f.cluster), r = compareBytes(b.elf, p.bytes); h = `<div class="verdict ${r.match ? 'yes' : 'no'}"><h3>${r.match ? 'Exact match' : 'Not a match'}</h3><p>${r.match ? `All ${num(r.local)} bytes are the same.` : `The first difference is at byte ${num(r.first)}. Yours is ${num(r.local)} bytes and the deployed one is ${num(r.chain)}.`}</p><p>${p.authority ? `It can still be replaced by <code>${esc(p.authority)}</code>` : 'Nobody can change it any more.'}</p></div>`; } catch (x) { h = `<p class="oops">${esc(x.message)}</p>`; }
        if (t === turn) $('vr').innerHTML = h;
      };
    },
    async deploy() {
      const plan = await deployPlan({ payer: '11111111111111111111111111111112', buffer: '11111111111111111111111111111113', program: '11111111111111111111111111111114', elf: B.elf });
      el.innerHTML = `<h2>Deploy to devnet</h2><p class="sub">Needs about ${((plan.needs + plan.fees) / 1e9).toFixed(3)} test SOL in a wallet set to devnet. You approve ${plan.writes.length + 2} transactions at once.</p><form id="df"><label for="up">Program to upgrade, if you have one</label><input id="up" value="${esc(f.upgrade)}" autocomplete="off" spellcheck="false">${lock}<button class="btn">Connect wallet and deploy</button></form><div id="dr" role="status"></div>`;
      $('up').oninput = e => { f.upgrade = e.target.value; }; $('df').onsubmit = e => { e.preventDefault(); if (!busy) send(B, $('dr'), $('df').querySelector('.btn')); };
    }
  };
  async function send(b, log, button) {
    const say = (m, bad) => { log.innerHTML = `<p class="${bad ? 'oops' : 'sub'}">${m}</p>`; }, U = CLUSTERS.devnet; busy = true; button.disabled = true; let opened;
    try {
      const w = window.phantom?.solana ?? window.solflare ?? window.backpack ?? window.solana; if (!w?.signAllTransactions) throw new Error('No Solana wallet found in this browser. Install one, or deploy from the command line');
      const upgrade = f.upgrade.trim() && address(f.upgrade);
      say('Waiting for your wallet'); if (!window.solanaWeb3) await new Promise((ok, no) => { const s = document.createElement('script'); s.src = WEB3; s.integrity = HASH; s.crossOrigin = 'anonymous'; s.onload = ok; s.onerror = () => no(new Error('A needed library didn’t load. Try again')); document.head.append(s); });
      const { Keypair, PublicKey, Transaction, TransactionInstruction } = window.solanaWeb3; await w.connect(); const payer = w.publicKey.toString(), buffer = Keypair.generate(), program = upgrade ? null : Keypair.generate(), id = upgrade || program.publicKey.toString();
      if (upgrade) { const p = await readProgram(U, id); if (p.authority !== payer) throw new Error('This wallet isn’t the program’s upgrade authority'); }
      const plan = await deployPlan({ payer, buffer: buffer.publicKey.toString(), program: id, elf: b.elf, upgrade: !!upgrade }), have = (await rpc(U, 'getBalance', [payer])).value; if (have < plan.needs + plan.fees) throw new Error(`This wallet has ${(have / 1e9).toFixed(3)} devnet SOL and needs about ${((plan.needs + plan.fees) / 1e9).toFixed(3)}`);
      const { value: { blockhash } } = await rpc(U, 'getLatestBlockhash', [{ commitment: 'confirmed' }]), groups = [[plan.open], plan.writes, [plan.finish]];
      const txs = groups.flat().map((ixs, i, all) => { const t = new Transaction({ feePayer: w.publicKey, recentBlockhash: blockhash }); for (const x of ixs) t.add(new TransactionInstruction({ programId: new PublicKey(x.program), keys: x.accounts.map(k => ({ pubkey: new PublicKey(k.key), isSigner: !!k.signer, isWritable: !!k.writable })), data: x.data })); if (i === 0) t.partialSign(buffer); if (i === all.length - 1 && program) t.partialSign(program); return t; });
      const signed = (await w.signAllTransactions(txs)).map(t => b64(t.serialize())); let at = 0;
      for (const [g, group] of groups.entries()) {
        const part = signed.slice(at, at += group.length), ids = []; for (const x of part) { say(`Sending ${ids.length + 1} of ${part.length}: ${['making space', 'copying the program', 'switching it on'][g]}`); ids.push(await rpc(U, 'sendTransaction', [x, { encoding: 'base64', preflightCommitment: 'confirmed' }])); } if (!g) opened = buffer.publicKey.toString();
        for (let t = 0, left = ids; left.length; t++) { if (t > 45) throw new Error('Solana didn’t confirm in time'); await new Promise(r => setTimeout(r, 1000)); const s = (await rpc(U, 'getSignatureStatuses', [left])).value; if (s.some(x => x?.err)) throw new Error('Solana refused a transaction'); left = left.filter((_, i) => !/confirmed|finalized/.test(s[i]?.confirmationStatus)); if (t % 5 === 4) for (const i of left) await rpc(U, 'sendTransaction', [part[ids.indexOf(i)], { encoding: 'base64', skipPreflight: true }]).catch(() => {}); }
      }
      opened = null; f.id = id; f.cluster = 'devnet'; f.upgrade = id; log.innerHTML = `<div class="verdict yes"><h3>${upgrade ? 'Upgraded' : 'Deployed'}</h3><p>${link(id)}</p><p>Open Verify to compare it with your source.</p></div>`;
    } catch (e) { const m = e?.code === 4001 ? 'You declined in the wallet, so nothing was sent' : e?.message ?? 'The wallet gave no reason'; say(esc(m) + (opened ? `. Some test SOL is held in buffer <code>${opened}</code>. Get it back with: solana program close --buffers` : ''), true); }
    finally { busy = false; button.disabled = false; }
  }
  el.addEventListener('click', e => {
    const k = e.target.dataset.sheet, p = e.target.closest('.grid p'); if (k) { sheet = k; for (const b of $('seg').children) b.setAttribute('aria-pressed', b === e.target); $('sheet').innerHTML = sheets[k](); mark(line); }
    if (p && +p.dataset.line) { mark(+p.dataset.line); pick(+p.dataset.line); }
  });
  el.addEventListener('change', e => { if (e.target.id === 'guard') { guard = e.target.checked; draw(); el.querySelector('#guard')?.focus(); } });
  el.addEventListener('click', async e => { const k = e.target.dataset.copy; if (!k || !B) return; const b = e.target, old = b.textContent; try { await navigator.clipboard.writeText({ idl: () => JSON.stringify(B.idl, null, 2), asm: () => B.asm, client: () => makeClient(B.idl) }[k]()); b.textContent = 'Copied'; } catch { b.textContent = 'Copying is blocked here'; } setTimeout(() => { b.textContent = old; }, 1600); });
  async function draw() { const t = ++turn; if (view === 'attack' || !make()) return; await views[view](t); if ($('guard')) $('guard').checked = guard; }
  return { show(v) { if (v !== view || v === 'attack') { view = v; el.scrollTop = 0; draw(); } }, update() { if (!busy) draw(); }, line(n) { if (n !== line) mark(n, true); } };
}
