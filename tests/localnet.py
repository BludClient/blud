"""A tiny Solana RPC server over a local runtime, for testing deploys. Usage: localnet.py PORT"""
import base64, json, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from http.server import BaseHTTPRequestHandler, HTTPServer
from runtime import runtime
from solders.pubkey import Pubkey
from solders.transaction import VersionedTransaction
svm = runtime()[0].with_blockhash_check(False); slot = 10; done = {}; svm.warp_to_slot(slot)
def call(m, p):
    global slot
    if m == 'getGenesisHash': return 'local'
    if m == 'getLatestBlockhash': return {'value': {'blockhash': str(svm.latest_blockhash())}}
    if m == 'getBalance': return {'value': svm.get_balance(Pubkey.from_string(p[0])) or 0}
    if m == 'airdrop': svm.airdrop(Pubkey.from_string(p[0]), p[1]); return True
    if m == 'getAccountInfo':
        a = svm.get_account(Pubkey.from_string(p[0]))
        return {'value': a and {'data': [base64.b64encode(bytes(a.data)).decode(), 'base64'], 'owner': str(a.owner), 'executable': a.executable, 'lamports': a.lamports}}
    if m == 'getSignatureStatuses': return {'value': [done.get(s) for s in p[0]]}
    if m == 'sendTransaction':
        t = VersionedTransaction.from_bytes(base64.b64decode(p[0])); s = str(t.signatures[0])
        if s not in done:
            r = svm.send_transaction(t); bad = hasattr(r, 'err'); done[s] = {'err': str(r.err()) if bad else None, 'confirmationStatus': 'confirmed'}; slot += 1; svm.warp_to_slot(slot)
            if bad: e = r.err(); c = getattr(getattr(e, 'err', None), 'code', None); del done[s]; raise Refused({'InstructionError': [e.index, {'Custom': c}]} if c is not None else str(e))
        return s
    raise ValueError('unknown ' + m)
class Refused(Exception): pass # worded the way mainnet's servers do
class H(BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def do_OPTIONS(self): self.send_response(204); [self.send_header('access-control-allow-' + k, '*') for k in ('origin', 'headers', 'methods')]; self.end_headers()
    def do_POST(self):
        q = json.loads(self.rfile.read(int(self.headers['content-length'])))
        try: o = {'result': call(q['method'], q.get('params') or [])}
        except Refused as e: o = {'error': {'code': -32002, 'message': 'Transaction simulation failed', 'data': {'err': e.args[0], 'logs': []}}}
        except Exception as e: o = {'error': {'code': -1, 'message': str(e)}}
        b = json.dumps({'jsonrpc': '2.0', 'id': q['id'], **o}).encode(); self.send_response(200); self.send_header('content-type', 'application/json'); self.send_header('access-control-allow-origin', '*'); self.send_header('content-length', str(len(b))); self.end_headers(); self.wfile.write(b)
HTTPServer(('127.0.0.1', int(sys.argv[1])), H).serve_forever()
