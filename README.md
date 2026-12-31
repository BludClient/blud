![Blud](brand/blud-x-banner.png)

# Blud

**[blud.dev](https://blud.dev)**

![The home page](brand/screens/home.png)

A Solana toolkit for programs written in a subset of Blood: browser compiler, attack tool, verification, devnet deploys, live network page and an MCP server for AI agents.

    node server/server.mjs        # the whole site, at http://localhost:4180
    node lander/blud.mjs          # the command line
    node lander/make.mjs          # rebuild the HTML pages
    node --test tests/engine.test.mjs tests/solana.test.mjs tests/money.test.mjs tests/client.test.mjs tests/server.test.mjs tests/key.test.mjs tests/ca.test.mjs

Needs Node 22 or later. Set `HELIUS_KEY`, or `RPC_MAINNET` for another provider, before putting the site online: the public Solana server is rate limited.
Compare the bytecode with a real Solana runtime: run `tests/solana.test.mjs` with `CASES=cases.json`, then `pip install solders` and `python tests/solana.py cases.json`. Do the same with `tests/money.test.mjs` and `tests/money.py` for SOL and token transfers.
Compare the language with the official compiler: `BLOOD=path/to/blood node tests/official.mjs`. It needs Clang and LLD.

## What it looks like

**Attack a program.** Blud tries transactions until your rule breaks, then shows the shortest way it happened.

![The compiler showing a vault broken in three steps](brand/screens/compiler.png)

**Watch the network.** Live figures from Solana mainnet.

![The live network page](brand/screens/network.png)

**Proven on mainnet.** Three example programs, deployed and used for real. Every completed step links to its transaction.

![Three example programs running on mainnet](brand/screens/mainnet.png)

## Put it online

On Cloudflare, which is how blud.dev runs:

    npx wrangler deploy

It uses a free public server for mainnet. When that server is busy, the live page asks Solana from the visitor's browser instead. To run a copy, first change `routes` in `wrangler.jsonc` to your own domain. For steadier live data, add a [Helius](https://helius.dev) key with `npx wrangler secret put HELIUS_KEY`. It covers mainnet and devnet, stays on the server, and the free server becomes the backup. Without it, AI agents can't read devnet programs, because Solana's devnet server refuses requests from Cloudflare. Suggestions are kept in the Durable Object's `suggestions` table.

Anywhere else:

    docker build -t blud . && docker run -p 80:8080 -e TRUST_PROXY=1 -e RPC_MAINNET=https://your-server blud

Any host that runs a container or Node 22 works. Point blud.dev at it and let the host or a proxy handle HTTPS. Leave out `TRUST_PROXY` if nothing sits in front of it. Keep `/app/data` on a volume, or suggestions are lost when the container is replaced.

## Show it working on devnet

    node lander/blud.mjs demo --keypair wallet.json

Needs a devnet wallet with about 0.5 test SOL, free from https://faucet.solana.com. It keeps the program keys in `demo-keys/`, which Git ignores. Then upload `lander/devnet.json` with the site.

Before a deploy, run `node tests/features.mjs`. It copies mainnet's current rules into the local tests, because Solana changes what it accepts.

On mainnet, `node lander/blud.mjs demo --cluster mainnet --keypair FILE --price` shows the cost without sending anything. Swap `--price` for `--real-sol` to run it. This spends real SOL, and nobody has audited the compiler.

## Validator, stage one

    cd validator && blood test && blood run -- devnet 10

Written in Blood itself and built with the official compiler. It joins gossip as a listener, lists the nodes it hears about and checks their signatures. Also `testnet` and `mainnet`.

## Notes

Project suggestions wait in `data/submissions.jsonl`. Listed projects are in `lander/explore.json`.
Nobody has audited the compiler. Devnet only.
