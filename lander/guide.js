// The guide. The site shows it and AI agents read it through the MCP server.
import { ERRORS } from './codegen.js';
export const docs = [
{ id: 'start', title: 'Start here', body: `
Blud turns a small Blood program into a Solana program in your browser, then attacks it to find a way to break its rule.

- Open the compiler and pick a program. It compiles as you type.
- Press Attack. If the rule breaks, you see the shortest list of transactions that did it.
- Fix the program, attack again, then download the \`.so\` file or deploy it to devnet.

Blud is an independent project. It isn’t made or endorsed by Anomaly or the Solana Foundation.` },
{ id: 'program', title: 'Write a program', body: `
A program has four parts: a struct with the state, an enum with every transaction someone can send, and the functions \`start\`, \`apply\` and \`check\`.

\`\`\`
struct Counter { count: u64 }
enum Action { Add(u8) }

fn start() -> Counter { Counter { count: 0 } }

fn apply(mut c: Counter, action: Action) {
    match action {
        .Add(n) => { c.count += n.to_u64() }
    }
}

fn check(before: Counter, after: Counter) {
    assert after.count >= before.count
}
\`\`\`

\`apply\` runs one transaction. If it fails, everything it did is undone. \`check\` holds the rule: it compares the state before and after each successful transaction, and may also take the action.` },
{ id: 'signers', title: 'Know who signed', body: `
Add \`by: Key\` as the third value of \`apply\` and Blud requires a signature. \`by\` is the signer’s address. You can store a \`Key\` in the state and compare it.

\`\`\`
struct Wallet { owner: Key, balance: u64 }

fn start(by: Key) -> Wallet { Wallet { owner: by, balance: 0 } }

fn apply(mut w: Wallet, action: Action, by: Key) fails { Error } {
    if by != w.owner { fail .NotOwner }
}
\`\`\`

During an attack, three people send transactions: Alice, who called \`start\`, Bob and Carol. Without \`by\`, anyone can send every action. \`Key\` is Blud’s own type, not part of Blood.` },
{ id: 'money', title: 'Move SOL and tokens', body: `
Add \`mut money: Sol\` as the fourth value of \`apply\`, or \`mut money: Token\` for one SPL token. \`money.take(n)\` moves \`n\` from the signer to the program. \`money.pay(n)\` moves \`n\` from the program to the signer. \`money.held\` is what the program holds. SOL is counted in lamports.

\`\`\`
fn apply(mut v: Vault, action: Action, by: Key, mut money: Sol) fails { Error } {
    match action {
        .Deposit(n) => { v.owed += n
            money.take(n) }
        .Withdraw(n) => { if by != v.owner { fail .NotOwner }
            v.owed -= n
            money.pay(n) }
    }
}

fn check(before: Vault, after: Vault, action: Action, by: Key, money: Sol) {
    assert money.held == after.owed
}
\`\`\`

The transfer happens once, after \`apply\` succeeds, for the difference between what was held before and after. So nothing moves if \`apply\` fails, and no other program runs in the middle. The program can never pay out more than it took in.

Money always goes to or from whoever signed. To pay someone else, record what they’re owed and let them withdraw it. \`Token\` works with the original SPL Token program, not Token-2022. Whoever starts the program chooses the token. In an attack, everyone has enough money to make any deposit.

\`Sol\`, \`Token\` and \`Key\` are Blud’s own types, not part of Blood.` },
{ id: 'language', title: 'Supported Blood', body: `
- Whole numbers from \`u8\` to \`u64\` and \`i8\` to \`i64\`, \`bool\`, structs and enums
- \`let\`, \`if\`, \`match\` with guards, \`for\`, \`while\`, \`is\`, \`break\`, \`continue\`, \`return\`
- Functions, methods, \`mut\` structs, constants, \`fail\`, \`fails\` and \`assert\`
- Lists of a fixed length, such as \`[u8; 9]\`: \`xs[i]\`, \`xs.len()\`, \`for x in xs\`, \`[0; 9]\`
- Text up to 32 bytes: \`str\`, \`==\`, \`.len()\`, \`.is_empty()\`
- Generic functions, structs and enums, such as \`Pair<A, B>\` and \`fn pick<T: Copy>\`
- \`Option<T>\` with \`??\`, \`.is_some()\` and \`.is_none()\`
- \`std.num.min\`, \`std.num.max\`, \`std.num.clamp\` and conversions such as \`n.to_u64()\`

Arithmetic stops the transaction when it overflows, as in Blood. A list position that’s out of range stops it too. Text never copies on its own, so write \`.clone()\` to keep it. \`Vec\`, traits, closures and slices aren’t supported yet.

Blud has its own compiler. We compare it with the official one, Blood 0.0.28: 2,816 random transactions and 153 deliberate crashes gave the same results in both. That is strong evidence, not a proof. Run it yourself with \`node tests/official.mjs\`.` },
{ id: 'attack', title: 'Read an attack', body: `
Blud sends lists of up to 24 random transactions, favouring small numbers, the largest numbers and numbers near those already in the state. After a break it removes every transaction and lowers every number it can.

If nothing breaks, look at the table. A transaction that never went through was never really tested. A clean result is a good sign, not a proof.` },
{ id: 'accounts', title: 'Accounts and data', body: `
Account 0 holds the state. It must be writable, owned by the program and exactly the size shown in the IDL. Account 1 is the signer, if \`apply\` takes \`by\`. A program that holds SOL also needs the System program. One that holds tokens needs, in order, the signer’s token account, the vault, the vault’s authority and the Token program. The vault is a token account that only the program can sign for. Its address is fixed by \`start\` and can’t be swapped later. The TypeScript client fills all of these in.

The first byte of the instruction is 0 for \`start\`, which takes one more byte for a token program: the bump of the vault’s authority, derived from the state account’s address. Otherwise it’s the action’s position in the enum, counting from 1. Its values follow in order, little-endian, at their own width. A \`Key\` is 32 bytes.

The state account begins with an 8-byte marker, then 8 bytes for the money held if the program moves any, then the vault’s address and bump for tokens. After that, every number or bool takes 8 bytes. A list is its values in a row, and text is its length followed by 32 bytes. In an instruction, text is one length byte and 32 bytes. Your own failures are custom errors from 6000 up, in source order. Lower codes are Blud’s, and the IDL explains them.

Anyone can call \`start\` on a new account, so create and start it in one transaction. The TypeScript client’s \`create\` does that.` },
{ id: 'format', title: 'Program format', body: `
Blud writes sBPF v3, the only version Solana still accepts for new programs, straight into an ELF file: one code segment that starts at byte 120, with no section table and no relocations. Programs that move money call Solana’s \`sol_invoke_signed_c\` and, for tokens, \`sol_create_program_address\`, each by the Murmur3 hash of its name.

Solana puts the input at \`0x400000000\`. The entrypoint receives its address in \`r1\`:

\`\`\`
offset   bytes   what
0        8       number of accounts: 1, 2, 3 for SOL or 6 for tokens
8        1       0xff when the account isn’t a duplicate
9        1       is it a signer
10       1       is it writable
16       32      state account address
48       32      its owner, which must be this program
80       8       lamports
88       8       data length
96       8       marker, 0x313064756c42
104      n       the state, 8 bytes per value (after the money fields, if any)
\`\`\`

Then come 10,240 spare bytes, the other accounts in the same layout, the instruction data with its length, and the program’s own address.

Inside the program, a function takes its arguments through a pointer in \`r1\`, writes its result where \`r2\` points and returns 0 in \`r0\`, or an error code that every caller passes straight up. Registers \`r6\` to \`r9\` survive calls. Each function has a 4,096-byte stack frame.` },
{ id: 'errors', title: 'Error codes', body: `
Your own failures are numbered from 6000, in the order they appear in the source. These are Blud’s:

\`\`\`
${Object.entries(ERRORS).map(([c, m]) => c.padEnd(5) + m).join('\n')}
\`\`\`

A failed transaction changes nothing.` },
{ id: 'guard', title: 'Enforce the rule on chain', body: `
By default \`check\` is only used for attacks. Turn on “Enforce the rule on chain” and every transaction also runs it: one that breaks the rule fails and is undone. It costs a little more compute.

A guarded build has different bytes, so use the same setting when you verify it.` },
{ id: 'verify', title: 'Verify a deployment', body: `
Paste a program’s address and choose its cluster. Blud compiles your source and compares every byte with what is deployed.

A match means the deployed program is exactly this source, compiled by this version of Blud. It says nothing about whether the source is safe or who wrote it. If the program still has an upgrade authority, that address can replace it later.` },
{ id: 'deploy', title: 'Deploy to devnet', body: `
In the browser, connect a wallet set to devnet and approve the transactions. The page keeps the program’s own key only until the deploy ends, and your wallet becomes the upgrade authority.

From the command line, use a wallet file that holds devnet SOL:

\`\`\`
node blud.mjs deploy program.blood --keypair wallet.json
\`\`\`

Blud refuses to deploy to mainnet. Nobody has audited its compiler.` },
{ id: 'commands', title: 'Command line', body: `
It needs Node 22 or later and nothing else.

\`\`\`
node blud.mjs new vault --template vault
node blud.mjs attack vault/program.blood --seconds 30
node blud.mjs build vault/program.blood --out build
node blud.mjs verify vault/program.blood --program ADDRESS
node blud.mjs discover --cluster devnet
node blud.mjs demo --keypair wallet.json
\`\`\`

\`build\` writes the \`.so\`, its assembly, an IDL and a TypeScript client. \`attack\` exits with 1 when a rule breaks, so it works in automated checks. \`demo\` deploys three repaired examples to devnet, moves real test SOL and tokens through them, and checks every account afterwards. The results appear on the Explore page.` },
{ id: 'agents', title: 'Connect an AI agent', body: `
Blud’s MCP server lets an agent learn the language, compile, attack, verify and look up the network. It never signs anything or handles a key. In Claude Code, run:

\`\`\`
claude mcp add --transport http blud SERVER/mcp
\`\`\`

Or run it on your own computer, without a network service:

\`\`\`
claude mcp add blud -- node server/mcp.mjs
\`\`\`

The server allows 30 compiles or attacks a minute per person, stops each after 20 seconds and accepts programs up to 256 KB.` },
{ id: 'network', title: 'Read the network page', body: `
The figures come from a public Solana server, so they show one node’s view. Each point on the chart is one minute. The line between points is rounded, but never goes above or below them. Superminority is the fewest validators that together hold over a third of the stake, enough to stop the network. Recent blocks are a sample, about one every two seconds. Program activity covers up to four blocks in a row, less than two seconds of Solana, so one busy block can change the order. It counts programs a transaction calls directly. Compute includes whatever those programs call in turn.

Blud doesn’t run a validator. The \`validator\` folder holds the first stage of one, written in Blood and built with the official compiler. It asks an entrypoint for your public address and the shred version, answers its ping, then reads the list of nodes from gossip and checks each signature. It doesn’t vote, store blocks or announce itself.` }
];
