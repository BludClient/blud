// The contract address on the home page. Only a fresh signature from the admin's wallet can change it.
import { ADMIN, words } from '../lander/ca-message.js'; import { address, unb58, unb64 } from '../lander/solana.js';
const no = (status, message) => { throw Object.assign(new Error(message), { status }); };
export const admin = env => env?.ADMIN_WALLET || ADMIN;
export async function change(body, last, owner, now = Date.now()) {
  let d; try { d = JSON.parse(body); } catch { no(400, 'Send JSON'); }
  let ca = ''; if (d?.ca !== '') try { ca = address(d?.ca); } catch { no(400, 'That isn’t a Solana address'); }
  // The time stops an old signature from being used again: it must be recent, and later than the last change.
  const time = d.time; if (!Number.isSafeInteger(time) || Math.abs(now - time) > 120000 || time <= (last?.time ?? 0)) no(401, 'That signature is too old. Sign again');
  let sig; try { sig = unb64(String(d.signature)); } catch { no(401, 'That signature isn’t valid'); }
  const key = await crypto.subtle.importKey('raw', new Uint8Array(unb58(owner)), { name: 'Ed25519' }, false, ['verify']);
  if (sig.length !== 64 || !await crypto.subtle.verify({ name: 'Ed25519' }, key, sig, new TextEncoder().encode(words(ca, time)))) no(401, 'Only the owner’s wallet can change this');
  return { ca, time };
}
