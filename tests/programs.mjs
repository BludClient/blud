// Programs that exercise every operator, type and statement the compiler knows.
const ints = ['u8', 'u16', 'u32', 'u64', 'i8', 'i16', 'i32', 'i64'];
const math = t => `@derive(Copy, Eq, Show)
struct S { r: ${t}, b: bool }
@derive(Copy, Eq, Show)
enum Action { Bin { op: u8, a: ${t}, b: ${t} }, Cmp { op: u8, a: ${t}, b: ${t} }, Same(${t}) }
@derive(Copy, Eq, Show)
enum Error { No }
fn start() -> S { S { r: 0, b: false } }
fn apply(mut s: S, action: Action) fails { Error } {
    match action {
        .Bin { op, a, b } => {
            s.r = match op % 11 { 0 => a + b, 1 => a - b, 2 => a * b, 3 => a / b, 4 => a % b, 5 => a & b, 6 => a | b, 7 => a ^ b, 8 => a << (b & 7), 9 => a >> (b & 7), _ => std.num.clamp(a, std.num.min(b, 3), std.num.max(b, 5)) }
        }
        .Cmp { op, a, b } => { s.b = match op % 8 { 0 => a < b, 1 => a <= b, 2 => a > b, 3 => a >= b, 4 => a == b, 5 => a != b, 6 => !(a < b) && b > 3, _ => a < 9 || b >= 100 } }
        .Same(n) => { ${t[0] === 'i' ? 's.r = -n' : 's.r = n << n'} }
    }
}
fn check(before: S, after: S) { assert true }
`;
export const programs = Object.fromEntries(ints.map(t => ['math_' + t, math(t)]));
programs.shapes = `@derive(Copy, Eq, Show)
struct P { x: i32, y: i32 }
@derive(Copy, Eq, Show)
enum Shape { Dot, Line(P), Box { a: P, b: P, on: bool } }
@derive(Copy, Eq, Show)
struct S { shape: Shape, last: P, n: u64, hits: u16 }
@derive(Copy, Eq, Show)
enum Side { Left, Right }
@derive(Copy, Eq, Show)
enum Action { Put(Shape), Move { by: P, side: Side }, Sum(u8), Swap, Find(u8), Deep(u8), Bad(i16) }
@derive(Copy, Eq, Show)
enum Error { Empty, Small, Other(u8) }
@derive(Copy, Eq, Show)
enum More { Far }
const STEP: u64 = 3
fn start() -> S { S { shape: .Dot, last: P { x: 1, y: -1 }, n: 0, hits: 0 } }
fn P.add(a: P, b: P) -> P { P { x: a.x + b.x, y: a.y + b.y } }
fn S.hit(mut s: S) { s.hits += 1 }
fn far(p: P) -> bool fails { More } { if p.x > 1000 { fail .Far }
    p.x > 100 }
fn dig(n: u64) -> u64 { if n == 0 { return 1 }
    n + dig(n - 1) }
fn corner(s: Shape, side: Side) -> P fails { Error } {
    match s {
        .Dot => fail .Empty
        .Line(p) => p
        .Box { a, b, on } if on => { if side == .Left { a } else { b } }
        .Box { b, .. } => b
    }
}
fn apply(mut s: S, action: Action) fails { Error, More } {
    s.hit()
    match action {
        .Put(shape) => { let old = s.shape
            s.shape = shape
            if old == s.shape { fail .Other(3) } }
        .Move { by, side } => { let c = corner(s.shape, side)?
            let moved = c.add(by)
            if far(moved)? { s.n += 1 }
            s.last = moved
            s.shape = .Box { a: moved, b: c, on: side != .Right } }
        .Sum(n) => { let t: u64 = 0
            for i in 0..=n { if i % 2 == 0 { continue }
                if i > 20 { break }
                t += i.to_u64() * STEP }
            let k = 0u64
            while k < 4 { k += 1
                if k == 3 { break } }
            s.n = t + k }
        .Swap => { s.last = P { x: s.last.y, y: s.last.x }
            s = S { n: s.n + 1, ..s } }
        .Find(n) => { if s.shape is .Line(p) | .Box { b: p, .. } { s.n = p.x.to_u64() % 97 } else { fail .Small }
            if n is 1 | 2 | 3 { s.n = 7 } }
        .Deep(n) => { s.n = dig((n % 20).to_u64()) }
        .Bad(n) => { s.n = (n.to_i64() * -3).to_u8().to_u64()
            s.last.x = n.to_i32().to_i8().to_i32() }
    }
}
fn check(before: S, after: S, action: Action) { if action is .Deep(_) { assert after.n >= 1 } }
`;

programs.lists = `@derive(Copy, Eq, Show)
struct Cell { n: i16, on: bool }
@derive(Copy, Eq, Show)
struct Board { cells: [u8; 9], grid: [[u16; 3]; 4], rich: [Cell; 5], sum: u64, last: Option<i16> }
enum Action { Put { at: u8, v: u8 }, Grid { x: u64, y: u8, v: u16 }, Sum, Fill([u8; 9]), Rich { at: u8, c: Cell }, Find(i16), Swap { a: u8, b: u8 }, Reset, Row([u16; 3]) }
enum Error { Taken, Missing }
fn start() -> Board { Board { cells: [0; 9], grid: [[0; 3]; 4], rich: [Cell { n: 1, on: false }; 5], sum: 0, last: .None } }
fn total(xs: [u8; 9]) -> u64 { let t: u64 = 0
    for x in xs { if x == 3 { continue }
        if x > 250 { break }
        t += x.to_u64() }
    t }
fn find(cs: [Cell; 5], n: i16) -> Option<i16> { let i: u64 = 0
    while i < cs.len() { if cs[i].n == n { return .Some(cs[i].n) }
        i += 1 }
    .None }
fn bump(mut xs: [u8; 9], i: u64) { xs[i] += 1 }
fn double(mut c: Cell) { c.n = c.n * 2 }
fn swap<T: Copy>(mut xs: [T; 9], a: u64, b: u64) { let t = xs[a]
    xs[a] = xs[b]
    xs[b] = t }
fn apply(mut b: Board, action: Action) fails { Error } {
    match action {
        .Put { at, v } => { if b.cells[at] != 0 && v < 200 { fail .Taken }
            b.cells[at] = v
            bump(mut b.cells, 8) }
        .Grid { x, y, v } => { b.grid[x % 5][y] = v
            b.grid[0] = b.grid[x % 4] }
        .Sum => { b.sum = total(b.cells) + b.grid[1][2].to_u64() }
        .Fill(xs) => { b.cells = xs
            if b.cells == xs && xs != [0; 9] { b.sum += 1 } }
        .Rich { at, c } => { b.rich[at % 6] = c
            double(mut b.rich[at % 5])
            b.rich[2].on = !b.rich[2].on }
        .Find(n) => { b.last = find(b.rich, n)
            if b.last.is_none() { fail .Missing } }
        .Swap { a, b: c } => { swap(mut b.cells, a.to_u64() % 10, c.to_u64() % 9) }
        .Reset => { b = Board { sum: b.sum, ..start() } }
        .Row(r) => { b.grid[3] = r
            for row in b.grid { b.sum = (b.sum + row[0].to_u64()) % 100000 } }
    }
}
fn check(before: Board, after: Board) { assert after.sum >= 0 }
`;
programs.text = `@derive(Eq, Show)
struct Profile { name: str, tags: [str; 2], edits: u32 }
enum Action { Rename(str), Tag { at: u8, tag: str }, Clear, Same, Long }
enum Error { Empty, Reserved }
fn start() -> Profile { Profile { name: "nobody", tags: ["", ""], edits: 0 } }
fn longest(a: str, b: str) -> str { if a.len() >= b.len() { a.clone() } else { b.clone() } }
fn apply(mut p: Profile, action: Action) fails { Error } {
    match action {
        .Rename(n) => { if n.is_empty() { fail .Empty }
            if n == "blood" { fail .Reserved }
            p.name = n.clone()
            p.edits += 1 }
        .Tag { at, tag } => { p.tags[at] = tag.clone() }
        .Clear => { p.tags = ["", "café \\"x\\""] }
        .Same => { if p.tags[0] == p.tags[1] { p.edits += 10 } }
        .Long => { p.name = longest(p.tags[0], p.tags[1])
            p.edits += p.name.len().to_u32() }
    }
}
fn check(before: Profile, after: Profile) { assert after.edits >= before.edits }
`;
programs.generics = `@derive(Copy, Eq, Show)
struct Pair<A, B> { a: A, b: B }
@derive(Copy, Eq, Show)
enum Tree<T> { Leaf(T), Two { l: T, r: T }, Nil }
@derive(Copy, Eq, Show)
struct S { p: Pair<u8, bool>, q: Pair<i32, Pair<u16, u64>>, o: Option<u64>, t: Tree<u8>, n: u64 }
enum Action { Set(Option<u64>), Flip, Pick { first: bool, x: u16 }, Grow(Tree<u8>), Half(u64) }
enum Error { Odd }
fn start() -> S { S { p: Pair { a: 1, b: false }, q: Pair { a: -1, b: Pair { a: 2, b: 3 } }, o: .None, t: .Nil, n: 0 } }
fn pick<T: Copy>(a: T, b: T, first: bool) -> T { if first { a } else { b } }
fn Pair.flip<A: Copy, B: Copy>(p: Pair<A, B>) -> Pair<B, A> { Pair { a: p.b, b: p.a } }
fn sum(t: Tree<u8>) -> u64 { match t { .Leaf(v) => v.to_u64(), .Two { l, r } => l.to_u64() + r.to_u64(), .Nil => 0 } }
fn half(n: u64) -> Option<u64> { if n % 2 == 0 { .Some(n / 2) } else { .None } }
fn apply(mut s: S, action: Action) fails { Error } {
    match action {
        .Set(o) => { s.o = o
            s.n = o ?? 7 }
        .Flip => { let f = s.p.flip()
            s.p = Pair { a: f.b + 1, b: !f.a } }
        .Pick { first, x } => { s.q.b.a = pick(s.q.b.a, x, first)
            s.q = pick(s.q, Pair { a: 5, b: Pair { a: x, b: 9 } }, x > 9)
            s.n = pick(1u64, 2, first) }
        .Grow(t) => { s.t = t
            s.n = sum(t) }
        .Half(n) => { if s.o is .Some(7) { fail .Odd }
            s.o = half(n)
            if s.o.is_some() { s.n = half(half(n) ?? 1) ?? n } }
    }
}
fn check(before: S, after: S) { assert after.n >= 0 }
`;
