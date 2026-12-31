// The admin page. It holds no secret: the server accepts a change only with a signature from the owner's wallet.
import { words } from './ca-message.js'; import { address, b58, b64, rpc, FROM_PAGES } from './solana.js'; import { smooth } from './smooth.js'; smooth();
const $ = id => document.getElementById(id), wallets = new Set(), say = (m, bad) => { $('said').textContent = m; $('said').className = bad ? 'oops' : 'sub'; };
// Wallets announce themselves to the page in the way all Solana wallets share.
const api = Object.freeze({ register: (...w) => { w.forEach(x => wallets.add(x)); return () => w.forEach(x => wallets.delete(x)); } });
addEventListener('wallet-standard:register-wallet', e => e.detail(api)); dispatchEvent(new CustomEvent('wallet-standard:app-ready', { detail: api }));
const jupiter = () => [...wallets].find(w => /jupiter/i.test(w.name) && w.features['standard:connect'] && w.features['solana:signMessage']);
const now = async () => { const r = await fetch('api/ca', { cache: 'no-store' }), d = await r.json(); if (!r.ok) throw new Error(d.error); return d; };
let wallet, account, risky = '';
const current = ca => { $('live').textContent = ca || 'Nothing. Visitors see “Not live yet”'; $('down').hidden = !ca; };
$('login').onclick = async () => {
  $('login').disabled = true; say('Waiting for Jupiter');
  try {
    wallet = jupiter(); if (!wallet) throw new Error('Jupiter wallet isn’t in this browser. Install the extension from jup.ag, or open this page inside the Jupiter app');
    const { accounts } = await wallet.features['standard:connect'].connect(), d = await now(); account = accounts.find(a => a.address === d.admin);
    if (!account) throw new Error(`This wallet can’t edit the site. Switch to ${d.admin.slice(0, 4)}…${d.admin.slice(-4)} in Jupiter and try again`);
    current(d.ca); $('value').value = d.ca; $('who').textContent = account.address; $('out').hidden = true; $('in').hidden = false; say(''); $('value').focus();
  } catch (e) { say(e?.message || 'Jupiter gave no reason', true); }
  $('login').disabled = false;
};
$('leave').onclick = async () => { try { await wallet?.features['standard:disconnect']?.disconnect(); } catch { /* it's gone either way */ } account = wallet = null; $('in').hidden = true; $('out').hidden = false; say(''); };
async function save(ca) {
  for (const b of $('in').querySelectorAll('button')) b.disabled = true;
  try {
    if (ca) {
      ca = address(ca);
      // A wrong address could cost visitors money, so look for the token first.
      if (risky !== ca) { say('Looking for the token'); let found = null; try { const a = (await rpc(FROM_PAGES, 'getAccountInfo', [ca, { encoding: 'jsonParsed' }])).value; found = a?.data?.parsed?.type === 'mint'; } catch { /* unknown */ }
        if (!found) { risky = ca; throw new Error(found === null ? 'Couldn’t check this address on Solana. Read it again, then press Save once more to use it anyway' : 'This isn’t a token on Solana mainnet yet. Read it again, then press Save once more to use it anyway'); } }
    }
    const { now: time } = await now(), bytes = new TextEncoder().encode(words(ca, time)); say('Approve the message in Jupiter');
    const [{ signature }] = await wallet.features['solana:signMessage'].signMessage({ account, message: bytes }); say('Saving');
    const r = await fetch('api/ca', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ca, time, signature: b64(signature) }) }), d = await r.json(); if (!r.ok) throw new Error(d.error);
    risky = ''; current(d.ca); $('value').value = d.ca; say(d.ca ? 'Saved. It’s on the home page now' : 'Taken down');
  } catch (e) { say(e?.code === 4001 || /reject|declin|cancel/i.test(e?.message) ? 'You declined, so nothing changed' : e?.message || 'Jupiter gave no reason', true); }
  for (const b of $('in').querySelectorAll('button')) b.disabled = false;
}
$('edit').onsubmit = e => { e.preventDefault(); save($('value').value.trim()); }; $('down').onclick = () => save('');
