"""Runs the recorded transactions on a real Solana runtime (pip install solders)."""
import json, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from runtime import runtime
from solders.account import Account
from solders.hash import Hash
from solders.instruction import Instruction, AccountMeta
from solders.keypair import Keypair
from solders.message import Message
from solders.pubkey import Pubkey
from solders.transaction import Transaction
bad = total = 0; units = {}
for name, p in json.load(open(sys.argv[1])).items():
    svm = runtime()[0].with_sigverify(False).with_blockhash_check(False)
    pid, acct, payer = Pubkey.new_unique(), Pubkey.new_unique(), Keypair()
    svm.airdrop(payer.pubkey(), 10**12); svm.add_program(pid, bytes.fromhex(p['elf']))
    for i, c in enumerate(p['cases']):
        svm.expire_blockhash()
        svm.set_account(acct, Account(10**9, bytes.fromhex(c['before']), pid, False, 0))
        metas = [AccountMeta(acct, False, True)]
        if p['signed']: metas.append(AccountMeta(Pubkey(c['by'].to_bytes(8, 'little') + bytes(24)), True, False))
        msg = Message.new_with_blockhash([Instruction(pid, bytes.fromhex(c['ix']), metas)], payer.pubkey(), svm.latest_blockhash())
        r = svm.send_transaction(Transaction.populate(msg, [__import__('solders.signature').signature.Signature.default()] * msg.header.num_required_signatures))
        code = 0
        if hasattr(r, 'err'):
            e = r.err()
            code = getattr(getattr(e, 'err', None), 'code', str(e)); cu = r.meta().compute_units_consumed()
        else: cu = r.compute_units_consumed()
        units[name] = max(units.get(name, 0), cu)
        after = bytes(svm.get_account(acct).data).hex(); total += 1
        if code != c['code'] or after != c['after']:
            bad += 1
            if bad < 6: print('MISMATCH', name, i, 'wanted', c['code'], 'got', code, str(r)[:500])
print(f'{total} transactions on a real Solana runtime, {bad} differences'); print(units); sys.exit(bool(bad))
