"""A local Solana runtime with the same features switched on as mainnet (see features.mjs)."""
import json, os
from solders.litesvm import LiteSVM, FeatureSet
from solders.pubkey import Pubkey
def runtime():
    on = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'mainnet-features.json'))); known = FeatureSet.default(); fs = LiteSVM.mainnet_feature_set(); have = set(map(str, known.inactive)) | set(map(str, known.active)); missing = [n for n, i in on.items() if i not in have]
    for i in on.values():
        if i in have: fs.activate(Pubkey.from_string(i), 0)
    return LiteSVM().with_feature_set(fs).with_builtins().with_default_programs(), missing
