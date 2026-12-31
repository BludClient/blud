"""Runs the transfers recorded by money.test.mjs on a real Solana runtime with the real System and Token programs."""
import json, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from runtime import runtime
from solders.account import Account
from solders.instruction import Instruction, AccountMeta
from solders.keypair import Keypair
from solders.message import Message
from solders.pubkey import Pubkey
from solders.signature import Signature
from solders.transaction import Transaction
bad = total = moved = 0; units = {}
for name, p in json.load(open(sys.argv[1])).items():
    svm = runtime()[0].with_sigverify(False).with_blockhash_check(False); pid, payer = Pubkey(bytes([7]) * 32), Keypair()
    svm.airdrop(payer.pubkey(), 10**12); svm.add_program(pid, bytes.fromhex(p['elf']))
    for i, c in enumerate(p['cases']):
        svm.expire_blockhash(); metas = []
        for a in c['accounts']:
            k = Pubkey(bytes.fromhex(a['key'])); metas.append(AccountMeta(k, a['signer'], a['writable']))
            if not a['builtin']: svm.set_account(k, Account(int(a['lamports']), bytes.fromhex(a['data']), Pubkey(bytes.fromhex(a['owner'])), False, 0))
        msg = Message.new_with_blockhash([Instruction(pid, bytes.fromhex(c['ix']), metas)], payer.pubkey(), svm.latest_blockhash())
        r = svm.send_transaction(Transaction.populate(msg, [Signature.default()] * msg.header.num_required_signatures)); code = 0
        if hasattr(r, 'err'): e = r.err(); code = getattr(getattr(e, 'err', None), 'code', str(e)); cu = r.meta().compute_units_consumed()
        else: cu = r.compute_units_consumed(); units[name] = max(units.get(name, 0), cu)
        total += 1; right = code == c['code'] if isinstance(c['code'], int) else code != 0; why = ''
        for a in c['accounts']:
            if a['builtin']: continue
            now = svm.get_account(Pubkey(bytes.fromhex(a['key']))); lam, data = (now.lamports, bytes(now.data).hex()) if now else (0, '')
            if str(lam) != a['after']['lamports'] or data != a['after']['data']: right = False; why = a['key'][:8]
            if a['data'] != a['after']['data'] or a['lamports'] != a['after']['lamports']: moved += 1
        if not right:
            bad += 1
            if bad < 6: print('MISMATCH', name, i, c['note'], 'wanted', c['code'], 'got', code, why, str(r)[:900])
print(f'{total} transfers and refusals on a real Solana runtime, {bad} differences'); print(units); sys.exit(bool(bad))
