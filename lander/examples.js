// Each program has one planted mistake and the edit that repairs it.
export const examples = [
{ id: 'vault', name: 'Vault', blurb: 'Pays out while it’s locked', fix: ['            if v.balance < n { fail .NotEnough }', '            if v.locked { fail .Locked }\n            if v.balance < n { fail .NotEnough }'], source: `// A vault that can be locked.
// The rule: a locked balance never goes down.

@derive(Copy, Eq, Show)
struct Vault { balance: u64, locked: bool }

enum Action { Deposit(u8), Withdraw(u8), Lock }
enum Error { Locked, NotEnough }

fn start() -> Vault {
    Vault { balance: 0, locked: false }
}

fn apply(mut v: Vault, action: Action) fails { Error } {
    match action {
        .Deposit(n) => { v.balance += n.to_u64() }
        .Withdraw(n) => {
            let n = n.to_u64()
            if v.balance < n { fail .NotEnough }
            v.balance -= n
        }
        .Lock => { v.locked = true }
    }
}

fn check(before: Vault, after: Vault) {
    if before.locked {
        assert after.balance >= before.balance
    }
}
` },
{ id: 'wallet', name: 'Shared wallet', blurb: 'Never asks who is withdrawing', fix: ['            let n = amount.to_u64()', '            if by != w.owner { fail .NotOwner }\n            let n = amount.to_u64()'], source: `// Anyone can pay in. Only the owner may take money out.
// The rule: nobody else ever lowers the balance.
// Key is an account address, and by is whoever signed.

@derive(Copy, Eq, Show)
struct Wallet { owner: Key, balance: u64 }

enum Action { Deposit(u8), Withdraw { amount: u8 } }
enum Error { NotOwner, NotEnough }

fn start(by: Key) -> Wallet {
    Wallet { owner: by, balance: 0 }
}

fn apply(mut w: Wallet, action: Action, by: Key) fails { Error } {
    match action {
        .Deposit(n) => { w.balance += n.to_u64() }
        .Withdraw { amount } => {
            let n = amount.to_u64()
            if w.balance < n { fail .NotEnough }
            w.balance -= n
        }
    }
}

fn check(before: Wallet, after: Wallet, action: Action, by: Key) {
    if by != before.owner {
        assert after.balance >= before.balance
    }
}
` },
{ id: 'escrow', name: 'Escrow', blurb: 'Accepts a price that changed', fix: ['            e.paid = e.price', '            if e.price > agreed.to_u64() { fail .PriceChanged }\n            e.paid = e.price'], source: `// A seller names a price and a buyer accepts it.
// The rule: a buyer never pays more than they agreed to.

@derive(Copy, Eq, Show)
struct Escrow { price: u64, paid: u64, sold: bool }

enum Action {
    SetPrice(u8),
    Buy { agreed: u8 },
}
enum Error { NotForSale, AlreadySold, PriceChanged }

fn start() -> Escrow {
    Escrow { price: 0, paid: 0, sold: false }
}

fn apply(mut e: Escrow, action: Action) fails { Error } {
    if e.sold { fail .AlreadySold }
    match action {
        .SetPrice(p) => { e.price = p.to_u64() }
        .Buy { agreed } => {
            if e.price == 0 { fail .NotForSale }
            e.paid = e.price
            e.sold = true
        }
    }
}

fn check(before: Escrow, after: Escrow, action: Action) {
    if action is .Buy { agreed } {
        assert after.paid <= agreed.to_u64()
    }
}
` },
{ id: 'pool', name: 'Token pool', blurb: 'Rounds in the trader’s favour', fix: ['    (reserve_out * n + reserve_in + n - 1) / (reserve_in + n)', '    reserve_out * n / (reserve_in + n)'], source: `// A pool that swaps SOL and tokens.
// The rule: a swap never shrinks sol * tokens.

@derive(Copy, Eq, Show)
struct Pool { sol: u64, tokens: u64 }

enum Action { SellSol(u16), SellTokens(u16) }
enum Error { Nothing }

fn start() -> Pool {
    Pool { sol: 1000, tokens: 1000 }
}

// How much the trader receives.
fn quote(reserve_in: u64, reserve_out: u64, n: u64) -> u64 {
    (reserve_out * n + reserve_in + n - 1) / (reserve_in + n)
}

fn apply(mut p: Pool, action: Action) fails { Error } {
    match action {
        .SellSol(n) => {
            if n == 0 { fail .Nothing }
            let out = quote(p.sol, p.tokens, n.to_u64())
            p.sol += n.to_u64()
            p.tokens -= out
        }
        .SellTokens(n) => {
            if n == 0 { fail .Nothing }
            let out = quote(p.tokens, p.sol, n.to_u64())
            p.tokens += n.to_u64()
            p.sol -= out
        }
    }
}

fn check(before: Pool, after: Pool) {
    assert after.sol * after.tokens >= before.sol * before.tokens
}
` },
{ id: 'curve', name: 'Bonding curve', blurb: 'Buys and sells along a price curve with a 1% fee', source: `// Prices each trade from two virtual reserves and keeps a 1% fee.
// The rule: a trade never makes sol * tokens smaller.

@derive(Copy, Eq, Show)
struct Curve { sol: u64, tokens: u64, fees: u64 }

enum Action { Buy(u32), Sell(u32) }
enum Error { Nothing, TooMuch }

const FEE_PERCENT: u64 = 1

fn start() -> Curve {
    Curve { sol: 30000, tokens: 1000000, fees: 0 }
}

// The new reserve, rounded up, so the curve never loses.
fn keep(a: u64, b: u64, next: u64) -> u64 {
    (a * b + next - 1) / next
}

fn apply(mut c: Curve, action: Action) fails { Error } {
    match action {
        .Buy(n) => {
            let paid = n.to_u64()
            let fee = (paid * FEE_PERCENT + 99) / 100
            if paid <= fee { fail .Nothing }
            let sol = c.sol + paid - fee
            c.tokens = keep(c.sol, c.tokens, sol)
            c.sol = sol
            c.fees += fee
        }
        .Sell(n) => {
            if n == 0 { fail .Nothing }
            let tokens = c.tokens + n.to_u64()
            let sol = keep(c.sol, c.tokens, tokens)
            let out = c.sol - sol
            let fee = (out * FEE_PERCENT + 99) / 100
            if out <= fee { fail .TooMuch }
            c.tokens = tokens
            c.sol = sol
            c.fees += fee
        }
    }
}

fn check(before: Curve, after: Curve) {
    assert after.sol * after.tokens >= before.sol * before.tokens
    assert after.fees >= before.fees
}
` },
{ id: 'game', name: 'Tic-tac-toe', blurb: 'Lets a player take a used square',
  fix: ['if at > 8 { fail .Outside }', 'if at > 8 { fail .Outside }\n            if g.cells[at] != 0 { fail .Taken }'],
  source: `// Two players take turns on a board of nine squares.
// The rule: once a square is taken, it never changes.

@derive(Copy, Eq, Show)
struct Game { cells: [u8; 9], turn: u8 }

enum Action { Play(u8) }
enum Error { Outside, Taken }

fn start() -> Game {
    Game { cells: [0; 9], turn: 1 }
}

fn apply(mut g: Game, action: Action) fails { Error } {
    match action {
        .Play(at) => {
            if at > 8 { fail .Outside }
            g.cells[at] = g.turn
            g.turn = 3 - g.turn
        }
    }
}

fn check(before: Game, after: Game) {
    for i in 0u64..9 {
        if before.cells[i] != 0 {
            assert after.cells[i] == before.cells[i]
        }
    }
}
` },
{ id: 'bank', name: 'Shared bank (real SOL)', blurb: 'Creates money when you send to yourself',
  fix: ['            let from = seat(b, by)?', '            let from = seat(b, by)?\n            if from == to { fail .Same }'],
  source: `// Three people keep real SOL in one account and can send it to each other.
// The rule: the program always holds exactly what it owes.

@derive(Copy, Eq, Show)
struct Bank { savers: [Option<Key>; 3], balances: [u64; 3] }

enum Action { Join, Deposit(u64), Withdraw(u64), Send { to: u64, amount: u64 } }
enum Error { Full, NotASaver, NotEnough, Same }

fn start() -> Bank {
    Bank { savers: [.None; 3], balances: [0; 3] }
}

fn seat(b: Bank, who: Key) -> u64 fails { Error } {
    for i in 0u64..3 {
        if b.savers[i] == .Some(who) { return i }
    }
    fail .NotASaver
}

fn apply(mut b: Bank, action: Action, by: Key, mut money: Sol) fails { Error } {
    match action {
        .Join => {
            for i in 0u64..3 {
                if b.savers[i].is_none() {
                    b.savers[i] = .Some(by)
                    return
                }
            }
            fail .Full
        }
        .Deposit(n) => {
            b.balances[seat(b, by)?] += n
            money.take(n)
        }
        .Withdraw(n) => {
            let i = seat(b, by)?
            if b.balances[i] < n { fail .NotEnough }
            b.balances[i] -= n
            money.pay(n)
        }
        .Send { to, amount } => {
            let from = seat(b, by)?
            let mine = b.balances[from]
            let theirs = b.balances[to]
            if mine < amount { fail .NotEnough }
            b.balances[from] = mine - amount
            b.balances[to] = theirs + amount
        }
    }
}

fn check(before: Bank, after: Bank, action: Action, by: Key, money: Sol) {
    let owed: u64 = 0
    for n in after.balances { owed += n }
    assert money.held == owed
}
` },
{ id: 'allowance', name: 'Allowance (real tokens)', blurb: 'Never counts what was spent',
  fix: ['            money.pay(n)\n            a.spent += n', '            money.pay(n)\n            a.left -= n\n            a.spent += n'],
  source: `// An owner fills a token account and lets one person spend part of it.
// The rule: the spender never gets more than they were granted.

@derive(Copy, Eq, Show)
struct Allowance { owner: Key, spender: Key, left: u64, spent: u64, granted: u64 }

enum Action { Fill(u64), Grant { to: Key, amount: u64 }, Spend(u64) }
enum Error { NotOwner, NotSpender, TooMuch }

fn start(by: Key) -> Allowance {
    Allowance { owner: by, spender: by, left: 0, spent: 0, granted: 0 }
}

fn apply(mut a: Allowance, action: Action, by: Key, mut money: Token) fails { Error } {
    match action {
        .Fill(n) => { money.take(n) }
        .Grant { to, amount } => {
            if by != a.owner { fail .NotOwner }
            a = Allowance { spender: to, left: amount, spent: 0, granted: amount, ..a }
        }
        .Spend(n) => {
            if by != a.spender { fail .NotSpender }
            if n > a.left { fail .TooMuch }
            money.pay(n)
            a.spent += n
        }
    }
}

fn check(before: Allowance, after: Allowance) {
    assert after.spent <= after.granted
}
` },
{ id: 'own', name: 'Your own', blurb: 'Start from a small counter', source: `// Write your own program here. Blud needs four things:
//   a struct with the state, and start() to create it
//   an enum with every transaction someone could send
//   apply(), which runs one transaction
//   check(), which holds the rule that must never break

@derive(Copy, Eq, Show)
struct Counter { count: u64 }

enum Action { Add(u8), Reset }

fn start() -> Counter {
    Counter { count: 0 }
}

fn apply(mut c: Counter, action: Action) {
    match action {
        .Add(n) => { c.count += n.to_u64() }
        .Reset => { c.count = 0 }
    }
}

fn check(before: Counter, after: Counter) {
    assert after.count >= before.count
}
` }];
