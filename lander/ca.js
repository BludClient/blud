// The contract address box. A change on the admin page reaches every open page at once.
const box = document.getElementById('ca'), text = box.querySelector('code'), button = box.querySelector('button'), said = box.querySelector('[role=status]'); let known, timer;
function show(ca) { known = ca; text.textContent = ca || 'Not live yet'; box.classList.toggle('none', !ca); button.hidden = !ca; }
async function ask() { try { const r = await fetch('api/ca', { cache: 'no-store' }); if (!r.ok) throw 0; show((await r.json()).ca); } catch { if (known === undefined) { text.textContent = 'Couldn’t load. Check @BludClient on X'; box.classList.add('none'); } } }
let tries = 0;
function listen() {
  let ws, beat, opened = false; try { ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api/ca/live`); } catch { return later(); }
  ws.onmessage = e => { if (e.data === 'pong') return; try { show(JSON.parse(e.data).ca); } catch { /* not for us */ } };
  ws.onopen = () => { opened = true; tries = 0; clearTimeout(timer); beat = setInterval(() => ws.readyState === 1 && ws.send('ping'), 45000); };
  ws.onclose = () => { clearInterval(beat); later(opened); };
}
// Without the live connection, ask now and then instead, and wait longer each time.
function later(was) { if (!was) ask(); clearTimeout(timer); timer = setTimeout(() => document.hidden ? later(true) : listen(), Math.min(60000, 5000 * 1.6 ** tries++) * (0.8 + Math.random() * 0.4)); }
listen();
box.addEventListener('click', async () => { if (!known) return; try { await navigator.clipboard.writeText(known); said.textContent = button.textContent = 'Copied'; } catch { button.textContent = 'Select it'; getSelection().selectAllChildren(text); } setTimeout(() => { button.textContent = 'Copy'; said.textContent = ''; }, 1600); });
