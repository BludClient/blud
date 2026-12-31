// Blud's engine: reads a subset of the Blood language, attacks a program with made-up
// transactions and reduces the first failure to a short one. No dependencies, no DOM.

export class SourceError extends Error { constructor(msg, at) { super(msg); this.line = at?.line ?? 1; this.col = at?.col ?? 1; } }

/* ---------- reading ---------- */
const KEY = new Set('fn struct enum const let mut if else match fail return assert for in while is fails true false pub priv namespace break continue'.split(' '));
export function lex(src) {
  const out = [], re = /(\/\/[^\n]*)|(\s+)|(\d[\d_]*)([iu](?:8|16|32|64))?|([A-Za-z_]\w*)|(\.\.=|\.\.|=>|->|\?\?|==|!=|<=|>=|&&|\|\||<<|>>|\+=|-=|\*=|\/=|%=|[-+*/%<>=!&|^(){}[\],:;.@?])|("(?:[^"\\\n]|\\.)*")/y;
  let line = 1, col = 1, nl = true;
  while (re.lastIndex < src.length) {
    const at = { line, col }, m = re.exec(src);
    if (!m) throw new SourceError(`Blud can’t read this character: ${src[src.length === 0 ? 0 : posOf(src, line, col)]}`, at);
    const t = m[0];
    if (m[7]) { if (/(^|[^\\])\$/.test(t)) throw new SourceError('Text with $values inside isn’t supported yet', at); let v; try { v = JSON.parse(t); } catch { throw new SourceError('Blud can’t read this text', at); } out.push({ k: 'text', v, ...at, nl }); }
    if (m[3]) out.push({ k: 'int', v: BigInt(m[3].replaceAll('_', '')), suffix: m[4], ...at, nl });
    else if (m[5]) out.push({ k: KEY.has(t) ? t : 'id', v: t, ...at, nl });
    else if (m[6]) out.push({ k: t, v: t, ...at, nl });
    if (!m[1] && !m[2]) nl = false;
    for (const c of t) if (c === '\n') { line++; col = 1; nl = true; } else col++;
  }
  out.push({ k: 'end', v: 'the end of the file', line, col, nl: true });
  return out;
}
const posOf = (s, line, col) => { let p = 0; for (let i = 1; i < line; i++) p = s.indexOf('\n', p) + 1; return p + col - 1; };

const BIN = { '||': 1, '&&': 2, '==': 4, '!=': 4, '<': 4, '<=': 4, '>': 4, '>=': 4, '|': 5, '^': 6, '&': 7, '<<': 8, '>>': 8, '+': 9, '-': 9, '*': 10, '/': 10, '%': 10 };
const LATER = { test: 'Tests aren’t needed here: Blud writes the attack for you. Remove the test block', trait: 0, impl: 0, layer: 0, service: 0, type: 0, linear: 0 };
export function parse(src) {
  const T = lex(src); let i = 0;
  const p = () => T[i], is = k => T[i].k === k, eat = k => is(k) ? T[i++] : null;
  const want = (k, what) => eat(k) ?? bad(`Expected ${what ?? `“${k}”`} but found ${p().k === 'end' ? p().v : `“${p().v}”`}`);
  const bad = (m, at = p()) => { throw new SourceError(m, at); };
  const name = what => want('id', what ?? 'a name');
  const type = () => { const at = p(); if (eat('[')) { const el = type(); if (!eat(';')) bad('A list needs a fixed length here, such as [u8; 9]', at); const n = want('int', 'a written-out number as the length'); want(']'); return { el, n: Number(n.v), name: 'list', at }; } const t = name('a type'), args = []; if (is('.')) bad('This type isn’t supported yet', t); if (eat('<')) { do args.push(type()); while (eat(',') && !is('>')); if (is('>>')) { T[i] = { ...T[i], k: '>', v: '>' }; } else want('>'); } return { name: t.v, args, at: t }; };
  const generics = () => { const g = []; if (eat('<')) { do { const n = name('a type name').v; if (eat(':')) { do name(); while (eat('+')); } g.push(n); } while (eat(',') && !is('>')); want('>'); } return g; };
  const list = (end, f) => { const r = []; while (!eat(end)) { r.push(f()); if (!eat(',') && !is(end) && !p().nl) want(',', `“,” or “${end}”`); } return r; };
  const items = [];
  while (!is('end')) {
    const derives = new Set(); while (eat('@')) { const w = name().v; if (eat('(')) { let d = 1; while (d) { if (is('end')) bad('This “(” is never closed'); if (is('(')) d++; if (is(')')) d--; if (w === 'derive' && is('id')) derives.add(p().v); i++; } } }
    eat('pub') ?? eat('priv');
    const at = p();
    if (eat('namespace')) { name(); while (eat('.')) name(); }
    else if (eat('struct')) { const n = name().v, g = generics(); want('{'); items.push({ k: 'struct', name: n, g, at, derives, fields: list('}', () => { eat('pub') ?? eat('priv'); const f = name(); want(':'); return { name: f.v, type: type(), at: f }; }) }); }
    else if (eat('enum')) {
      const n = name().v, g = generics(); want('{');
      items.push({ k: 'enum', name: n, g, at, derives, variants: list('}', () => {
        const v = name();
        if (eat('(')) return { name: v.v, at: v, tuple: true, fields: list(')', () => ({ type: type() })).map((f, n) => ({ ...f, name: String(n) })) };
        if (eat('{')) return { name: v.v, at: v, fields: list('}', () => { const f = name(); want(':'); return { name: f.v, type: type() }; }) };
        return { name: v.v, at: v, fields: [] };
      }) });
    }
    else if (eat('const')) { const n = name(); want(':'); const t = type(); want('='); items.push({ k: 'const', name: n.v, type: t, value: expr(), at }); }
    else if (eat('fn')) {
      let n = name().v; if (eat('.')) n += '.' + name().v;
      const g = generics();
      want('('); const params = list(')', () => { const mut = !!eat('mut'); if (p().v === 'move') i++; const a = name(); want(':'); return { name: a.v, mut, type: type(), at: a }; });
      let ret = null, fails = [];
      if (eat('->')) { if (eat('(')) want(')'); else ret = type(); }
      if (eat('fails')) { want('{'); fails = list('}', type); }
      if (is('id')) bad(`“${p().v}” isn’t supported here yet`);
      items.push({ k: 'fn', name: n, g, params, ret, fails, body: block(), at });
    }
    else bad(at.v in LATER ? LATER[at.v] || `“${at.v}” isn’t supported yet` : `Expected a struct, enum, const or fn but found “${at.v}”`);
  }
  return items;

  function block() { const at = want('{'), body = []; while (!eat('}')) { if (is('end')) bad('This “{” is never closed', at); if (eat(';')) continue; const s = stmt(); body.push(s); if (!is('}') && !is(';') && !p().nl) bad(`Unexpected “${p().v}”`); } return { k: 'block', body, at }; }
  function stmt() {
    const at = p();
    if (eat('let')) { eat('mut'); const n = name(); const t = eat(':') ? type() : null; want('='); return { k: 'let', name: n.v, type: t, value: expr(), at }; }
    if (eat('assert')) { const from = i, value = expr(), a = T[from], z = T[i - 1]; return { k: 'assert', value, at, text: src.slice(posOf(src, a.line, a.col), posOf(src, z.line, z.col) + String(z.v).length) }; }
    if (eat('return')) return { k: 'return', value: is('}') || p().nl ? null : expr(), at };
    if (eat('while')) return { k: 'while', cond: expr(true), body: block(), at };
    if (eat('for')) { const n = name(); want('in'); const a = expr(true); if (is('{')) return { k: 'each', name: n.v, list: a, body: block(), at }; const inc = eat('..=') ? true : (want('..', 'a range such as 0..10, or a list'), false); return { k: 'for', name: n.v, a, b: expr(true), inc, body: block(), at }; }
    if (eat('break')) return { k: 'break', at }; if (eat('continue')) return { k: 'continue', at };
    const e = expr();
    if (/^([-+*/%])?=$/.test(p().k)) { const op = T[i++].k; return { k: 'set', to: e, op: op.slice(0, -1), value: expr(), at }; }
    return e;
  }
  function expr(cond = false, min = 1) {
    let l = unary(cond);
    for (;;) {
      if (is('??') && min <= 3) { const at = T[i++]; l = { k: 'else', l, r: expr(cond, 4), at }; continue; }
      if (is('is') && min <= 4) { const at = T[i++]; l = { k: 'is', value: l, pats: pats(), at }; continue; }
      const q = BIN[p().k]; if (!q || q < min || (p().nl && p().k !== '&&' && p().k !== '||')) return l;
      const op = T[i++]; l = { k: 'bin', op: op.k, l, r: expr(cond, q + 1), at: op };
    }
  }
  function unary(cond) { const at = p(); if (eat('-')) return { k: 'neg', value: unary(cond), at }; if (eat('!')) return { k: 'not', value: unary(cond), at }; return post(cond); }
  function args() { return list(')', () => { const at = p(), mut = !!eat('mut'); if (p().v === 'move' && T[i + 1].k === 'id') i++; return { mut, value: expr(), at }; }); }
  function fields() { let rest = null; const f = list('}', () => { if (eat('..')) { rest = expr(); return null; } const n = name('a field name'); return { name: n.v, at: n, value: eat(':') ? expr() : { k: 'name', name: n.v, at: n } }; }).filter(Boolean); return { fields: f, rest }; }
  function payload(cond) { if (!p().nl && eat('(')) return { tuple: args().map(a => a.value) }; if (!cond && !p().nl && eat('{')) return fields(); return {}; }
  function post(cond) {
    let e = atom(cond);
    for (;;) {
      if (p().nl) return e;
      const at = p();
      if (eat('.')) {
        const n = name('a field or method');
        if (e.k === 'name' && /^[A-Z]/.test(e.name) && /^[A-Z]/.test(n.v)) e = { k: 'variant', of: e.name, name: n.v, at: e.at, ...payload(cond) };
        else if (!p().nl && eat('(')) e = { k: 'method', on: e, name: n.v, args: args(), at: n };
        else e = { k: 'field', on: e, name: n.v, at: n };
      } else if (e.k === 'name' && eat('(')) e = { k: 'call', name: e.name, args: args(), at: e.at };
      else if (e.k === 'name' && !cond && /^[A-Z]/.test(e.name) && eat('{')) e = { k: 'new', name: e.name, ...fields(), at: e.at };
      else if (eat('?')) e.asked = at; // a failure passes through on its own
      else if (eat('[')) { const n = expr(); if (is('..')) bad('Slices aren’t supported yet'); want(']'); e = { k: 'index', on: e, i: n, at }; }
      else return e;
    }
  }
  function atom(cond) {
    const at = p();
    if (eat('int')) return { k: 'int', v: at.v, suffix: at.suffix, at };
    if (eat('true')) return { k: 'bool', v: true, at }; if (eat('false')) return { k: 'bool', v: false, at };
    if (eat('(')) { const e = expr(); want(')'); return e; }
    if (eat('text')) return { k: 'text', v: at.v, at };
    if (eat('[')) { if (eat(']')) bad('An empty list has no type here', at); const a = expr(); if (eat(';')) { const n = want('int', 'a written-out number as the length'); want(']'); return { k: 'list', items: [a], n: Number(n.v), at }; } const items = [a]; while (!eat(']')) { if (!eat(',') && !p().nl) want(',', '“,” or “]”'); if (!is(']')) items.push(expr()); } return { k: 'list', items, at }; }
    if (eat('.')) { const n = name('a variant'); return { k: 'variant', of: null, name: n.v, at, ...payload(cond) }; }
    if (eat('fail')) return { k: 'fail', value: expr(cond), at };
    if (is('{')) return block();
    if (eat('if')) { const c = expr(true), a = block(); return { k: 'if', cond: c, a, b: eat('else') ? (is('if') ? atom() : block()) : null, at }; }
    if (eat('match')) {
      const value = expr(true); want('{'); const arms = [];
      while (!eat('}')) { const a = p(), ps = pats(), guard = eat('if') ? expr(true) : null; want('=>'); const body = stmt(); arms.push({ pats: ps, guard, body, at: a }); if (!eat(',') && !is('}') && !p().nl) want(',', 'a new line or “,”'); }
      return { k: 'match', value, arms, at };
    }
    if (eat('id')) return { k: 'name', name: at.v, at };
    bad(`Expected a value but found ${at.k === 'end' ? at.v : `“${at.v}”`}`);
  }
  function pats() { const r = [pat()]; while (eat('|')) r.push(pat()); return r; }
  function pat() {
    const at = p();
    if (eat('int')) return { k: 'lit', v: at.v, at }; if (eat('true')) return { k: 'lit', v: true, at }; if (eat('false')) return { k: 'lit', v: false, at };
    if (is('id') && !(T[i + 1].k === '.')) { i++; return { k: 'bind', name: at.v, at }; }
    if (is('id')) i++;
    want('.', 'a pattern such as .Deposit(n)'); const v = name().v;
    if (eat('(')) return { k: 'var', name: v, subs: list(')', pat).map((q, n) => ({ field: String(n), pat: q })), at, exact: true };
    if (eat('{')) { let open = false; const subs = list('}', () => { if (eat('..')) { open = true; return null; } const n = name(); return { field: n.v, pat: eat(':') ? pat() : { k: 'bind', name: n.v, at: n } }; }).filter(Boolean); return { k: 'var', name: v, subs, at, exact: !open }; }
    return { k: 'var', name: v, subs: [], at };
  }
}

/* ---------- checking and compiling ---------- */
export const person = n => ({ '#0': BigInt(n), '#1': 0n, '#2': 0n, '#3': 0n });
const isKey = v => typeof v === 'object' && v !== null && '#0' in v;
export class Trap { constructor(kind, at) { this.kind = kind; this.at = at; } }
class Fail { constructor(v) { this.value = v; } }
class Broken { constructor(node, l, r) { this.node = node; this.l = l; this.r = r; } }
const RET = { v: undefined }, BRK = {}, CNT = {}, BUDGET = 50_000;
let fuel = 0, depth = 0;
const DEEP = 64; // Solana's own limit on nested calls
const INT = {}; for (const b of [8, 16, 32, 64]) { INT['u' + b] = [0n, (1n << BigInt(b)) - 1n]; INT['i' + b] = [-(1n << BigInt(b - 1)), (1n << BigInt(b - 1)) - 1n]; }
const isInt = t => t in INT;
export const clone = v => { if (v === null || typeof v !== 'object') return v; if (Array.isArray(v)) return v.map(clone); const o = {}; for (const k in v) o[k] = clone(v[k]); return o; };
const same = (a, b) => { if (typeof a !== 'object' || a === null) return a === b; if (a.$tag !== b.$tag) return false; for (const k in a) if (!same(a[k], b[k])) return false; return true; };

export function compile(src) {
  try { return build(src); } catch (e) { if (e instanceof RangeError) throw new SourceError('This program is nested too deeply to read', { line: 1, col: 1 }); throw e; }
}
function build(src) {
  setup();
  const items = parse(src), types = new Map(), fns = new Map(), consts = new Map(), forms = new Map(), makers = new Map(); let env = {};
  const ALL = new Set(['Copy', 'Eq', 'Show']);
  if (!items.some(d => d.name === 'Option')) forms.set('Option', { k: 'enum', name: 'Option', g: ['T'], derives: ALL, variants: [{ name: 'Some', tuple: true, fields: [{ name: '0', type: { name: 'T', args: [] } }] }, { name: 'None', fields: [] }] });
  const err = (m, at) => { throw new SourceError(m, at); };
  if (/\bKey\b/.test(src) && !items.some(d => d.name === 'Key')) types.set('Key', { k: 'struct', name: 'Key', derives: new Set(['Copy', 'Eq', 'Show']), fields: ['#0', '#1', '#2', '#3'].map(name => ({ name, type: { name: 'u64' } })) });
  // Real money. held is what the program has taken in and not yet paid out. Only take and pay can change it.
  for (const n of ['Sol', 'Token']) if (new RegExp(`\\b${n}\\b`).test(src) && !items.some(d => d.name === n)) types.set(n, { k: 'struct', name: n, money: n.toLowerCase(), derives: new Set(['Eq', 'Show']), fields: [{ name: 'held', type: { name: 'u64' } }] });
  const cash = t => types.get(t)?.money;
  const taken = n => types.has(n) || forms.has(n) || isInt(n) || n === 'bool' || n === 'str';
  for (const d of items) {
    if (d.k === 'struct' || d.k === 'enum') { if (taken(d.name)) err(`${d.name} is defined twice`, d.at); (d.g?.length ? forms : types).set(d.name, d); }
    if (d.k === 'fn') { if (fns.has(d.name) || makers.has(d.name)) err(`${d.name} is defined twice`, d.at); d.g.length ? makers.set(d.name, d) : fns.set(d.name, { d, run: null }); }
  }
  // Every type gets one plain name, such as [u8; 9] or Option<u64>. Generic ones are written out the first time they're used.
  const ty = t => {
    if (t.el) { const el = t.plain ?? ty(t.el), name = `[${el}; ${t.n}]`; if (t.n < 1 || t.n > 1000) err('A list can hold 1 to 1,000 values', t.at); if (!types.has(name)) types.set(name, { k: 'list', name, el, n: t.n, at: t.at, fields: [], get derives() { return isInt(el) || el === 'bool' ? ALL : types.get(el).derives; } }); return name; }
    if (Object.hasOwn(env, t.name)) return env[t.name] ?? err(`Blud can’t tell what ${t.name} is here`, t.at);
    if (isInt(t.name) || t.name === 'bool') return t.name;
    if (t.name === 'str') { if (!types.has('str')) types.set('str', { k: 'text', name: 'str', size: 5, fields: [], derives: new Set(['Eq', 'Show']) }); return 'str'; }
    const g = forms.get(t.name); if (g) { if (t.args?.length !== g.g.length) err(`${t.name} needs ${g.g.length} type${g.g.length > 1 ? 's' : ''} in < >`, t.at); return fill(g, t.args.map(ty)); }
    if (!types.has(t.name)) err(`There’s no type called ${t.name}`, t.at); if (t.args?.length) err(`${t.name} takes no types`, t.at); return t.name;
  };
  function fill(g, args) { const name = `${g.name}<${args.join(', ')}>`; if (types.has(name)) return name; if (types.size > 300) err('This program needs too many generic types', g.at); const d = { ...g, name, form: g.name, args }, own = env; if (g.name === 'Option' && args[0] && !copies(args[0])) d.derives = new Set(['Eq', 'Show']); types.set(name, d); env = Object.fromEntries(g.g.map((n, i) => [n, args[i]])); try { if (d.k === 'struct') d.fields = g.fields.map(f => ({ ...f, t: ty(f.type) })); else d.variants = g.variants.map(v => ({ ...v, fields: v.fields.map(f => ({ ...f, t: ty(f.type) })) })); } finally { env = own; } return name; }
  const copies = t => isInt(t) || t === 'bool' || !t || t === 'never' || !!types.get(t)?.derives.has('Copy');
  for (const d of [...types.values()]) {
    const seen = new Set();
    for (const v of d.k === 'enum' ? d.variants : [d]) { for (const f of v.fields) f.t = ty(f.type); if (d.k === 'enum') { if (seen.has(v.name)) err(`${v.name} is listed twice`, v.at); seen.add(v.name); } }
  }
  for (const d of types.values()) if (d.derives.has('Copy') && d.k !== 'list') for (const v of d.k === 'enum' ? d.variants : [d]) for (const f of v.fields) if (!copies(f.t)) err(`${f.name} holds ${f.t}, which never copies. Drop Copy from @derive on ${d.name}`, d.at);
  const visit = (n, path) => { const d = types.get(n); if (!d) return; if (d.money && path.length) err(`${n} can’t be stored. Pass it to a function as mut money: ${n}`, types.get(path[0]).at); if (d.k === 'list') return visit(d.el, [...path, n]); if (path.includes(n)) err(`${n} contains itself, which isn’t supported`, d.at); for (const v of d.k === 'enum' ? d.variants : [d]) for (const f of v.fields) visit(f.t, [...path, n]); };
  for (const n of types.keys()) visit(n, []);
  const say = t => t ?? 'nothing';
  // Values that don't copy have to be cloned to be kept, as Blood asks.
  const own = e => { if (e.moves && !copies(e.t)) err(`${e.t} doesn’t copy on its own. Add .clone() here`, e.at); return e; };
  const need = (e, t, what = 'This') => { if (e.t !== t && e.t !== 'never') err(`${what} should be ${say(t)}, but it’s ${say(e.t)}`, e.at); return e; };

  for (const d of items) if (d.k === 'const') { const t = ty(d.type), e = need(comp(d.value, { vars: [], fn: null, size: { n: 0 } }, t), t); try { consts.set(d.name, { t, v: e.f([]) }); } catch (x) { if (x instanceof Trap) err(`This constant can’t be worked out: ${x.kind}`, d.at); throw x; } }
  function settle(F) {
    const d = F.d; F.params = d.params.map(p => ({ ...p, t: ty(p.type) })); F.ret = d.ret ? ty(d.ret) : null; F.fails = d.fails.map(ty);
    for (const p of F.params) if (p.mut && !/struct|list/.test(types.get(p.t)?.k)) err('Only structs and lists can be passed as mut for now', p.at);
  }
  for (const F of fns.values()) settle(F);
  for (const F of fns.values()) { env = F.env ?? {};
    const cx = { vars: F.params.map((p, n) => ({ name: p.name, t: p.t, slot: n, ro: !p.mut })), fn: F, size: { n: F.params.length } };
    const body = comp(F.d.body, cx, F.ret); if (F.ret) own(need(body, F.ret, `The result of ${F.d.name}`)); env = {};
    F.body = F.d.body; F.slots = cx.size.types ?? {};
    F.run = args => { if (++fuel > BUDGET) throw new Trap('ran for too long', F.d.at); if (depth >= DEEP) throw new Trap('too many nested calls', F.d.at); depth++; try { return body.f(args); } catch (e) { if (e === RET) { const v = RET.v; RET.v = undefined; return v; } throw e; } finally { depth--; } };
  }

  /* what every program needs */
  const fn = (n, hint) => fns.get(n) ?? err(`Add a function called ${n}: ${hint}`, { line: 1, col: 1 });
  const start = fn('start', 'it returns the state before the first transaction'), apply = fn('apply', 'it runs one transaction'), check = fn('check', 'it holds the rule that must never break');
  const first = () => start.params.length ? [person(1)] : [];
  const S = start.ret, A = apply.params[1]?.t;
  const signed = apply.params[2]?.t === 'Key';
  if (start.params.length > 1 || start.params[0] && (start.params[0].t !== 'Key' || !signed) || types.get(S)?.k !== 'struct') err('start should return your state struct. It takes nothing, or by: Key if apply does too', start.d.at);
  const M = signed ? cash(apply.params[3]?.t) : undefined, withCash = !!apply.params[3];
  if (withCash && (!M || !apply.params[3].mut)) err('The fourth value of apply is the money: mut money: Sol, or mut money: Token', apply.d.at);
  if (apply.params.length !== (signed ? withCash ? 4 : 3 : 2) || apply.params[0].t !== S || !apply.params[0].mut || types.get(A)?.k !== 'enum') err(`apply should look like fn apply(mut v: ${S}, action: Action), where Action is an enum. A third value, by: Key, is who signed`, apply.d.at);
  const shape = check.params.map(p => p.t).join(), full = [S, S, A, 'Key', apply.params[3]?.t].slice(0, apply.params.length + 1);
  if (check.params.length < 2 || shape !== full.slice(0, check.params.length).join()) err(`check should look like fn check(before: ${S}, after: ${S}) and may take the action, then who signed, then the money`, check.d.at);
  if (!hasAssert(check.d.body) && ![...fns.values()].some(f => f !== apply && f !== start && hasAssert(f.d.body))) err('check has no assert, so no rule could ever break', check.d.at);
  try { fuel = 0; start.run(first()); } catch (x) { if (x instanceof Trap) err(`start stopped before the first transaction: ${x.kind}`, x.at); if (x instanceof Fail) err('start failed before the first transaction', start.d.at); throw x; }
  return { state: S, action: A, types, fns, signed, startsSigned: start.params.length === 1, money: M, start: () => { fuel = 0; const s = start.run(first()); if (M) s['@held'] = 0n; return s; },
    apply: (v, a) => { fuel = 0; if (!M) return void apply.run([v, a, a['@by']]); const m = { held: v['@held'] }; delete v['@held']; try { apply.run([v, a, a['@by'], m]); } finally { v['@held'] = m.held; } },
    check: (b, v, a) => { fuel = 0; const bare = x => { if (!M) return x; const { '@held': _, ...o } = x; return o; }; check.run([bare(b), bare(v), a, a['@by'], M && { held: v['@held'] }]); }, checkArity: check.params.length };


  /* one small compiler per kind of syntax: each returns { t: type, f: frame => value } */
  var C; function setup() { C = {
    int: (n, cx, want) => { const t = n.suffix ?? (isInt(want) ? want : 'i64'); if (n.v > INT[t][1]) err(`${n.v} doesn’t fit in ${t}`, n.at); return { t, f: () => n.v, lit: !n.suffix }; },
    text: n => { const t = ty({ name: 'str' }); if (new TextEncoder().encode(n.v).length > 32) err('Text can hold up to 32 bytes', n.at); return { t, f: () => n.v }; },
    list: (n, cx, want) => {
      const w = types.get(want), hint = w?.k === 'list' ? w.el : undefined; let el = hint; if (!el) { const first = n.items.map(x => comp(x, cx)).find(x => !x.lit); el = first?.t ?? err('Blud can’t tell what this list holds. Add a type, such as let xs: [u8; 3] = …', n.at); }
      const fs = n.items.map(x => own(need(comp(x, cx, el), el, 'This list value')).f), k = n.n ?? fs.length; if (n.n !== undefined && !copies(el)) err(`${el} doesn’t copy, so it can’t fill a list`, n.at); const t = ty({ el: { name: 'x' }, n: k, at: n.at, plain: el });
      return { t, f: n.n === undefined ? e => fs.map(f => clone(f(e))) : e => { const v = fs[0](e); return Array.from({ length: k }, () => clone(v)); } };
    },
    index: (n, cx) => {
      const o = comp(n.on, cx), d = types.get(o.t); if (d?.k !== 'list') err(`${say(o.t)} isn’t a list`, n.at); const i = comp(n.i, cx, 'u64'); if (i.t?.[0] !== 'u' || !isInt(i.t)) err('A position must be an unsigned number, such as u64', n.i.at);
      const g = o.f, h = i.f, at = n.at, k = BigInt(d.n); return { t: d.el, place: o.place, ro: o.ro, f: e => { const v = g(e), x = h(e); if (x < 0n || x >= k) throw new Trap('list position out of range', at); return v[x]; } };
    },
    else: (n, cx, want) => { const a = comp(n.l, cx, want && `Option<${want}>`), d = types.get(a.t); if (d?.form !== 'Option') err('?? needs an Option on its left', n.at); const t = d.args[0], b = need(comp(n.r, cx, t), t, 'The value after ??'); return { t, moves: a.place || b.moves, f: e => { const v = a.f(e); return v.$tag === 'Some' ? v[0] : b.f(e); } }; },
    each: (n, cx) => { const mark = cx.vars.length, l = comp(n.list, cx), d = types.get(l.t); if (d?.k !== 'list') err(`for needs a range or a list, but this is ${say(l.t)}`, n.at); const s = n.slot = bind(cx, n.name, d.el, true).slot, g = comp(n.body, cx).f; cx.vars.length = mark; return { t: null, f: e => { for (const x of clone(l.f(e))) { e[s] = x; if (turn(g, e, n.at)) break; } } }; },
    bool: n => ({ t: 'bool', f: () => n.v }),
    name: (n, cx) => {
      const v = look(cx, n.name); if (v) { const s = n.slot = v.slot; return { t: v.t, f: e => e[s], place: true, ro: v.ro }; }
      const c = consts.get(n.name); if (c) { n.value = c.v; return { t: c.t, f: () => c.v }; }
      err(`There’s nothing called ${n.name} here`, n.at);
    },
    field: (n, cx) => {
      const o = comp(n.on, cx), d = types.get(o.t), f = d?.k === 'struct' && d.fields.find(f => f.name === n.name); if (!f) err(`${say(o.t)} has no field called ${n.name}`, n.at);
      const g = o.f, k = n.name; return { t: f.t, f: e => g(e)[k], place: o.place, ro: o.ro };
    },
    block: (n, cx, want) => {
      const mark = cx.vars.length, list = []; let last = { t: null, f: () => undefined };
      n.body.forEach((s, i) => { last = comp(s, cx, i === n.body.length - 1 ? want : undefined); list.push(last.f); });
      const moves = last.moves;
      cx.vars.length = mark; const k = list.length;
      if (k === 1) return { t: last.t, moves, f: list[0] };
      return { t: last.t, moves, f: e => { let v; for (let i = 0; i < k; i++) v = list[i](e); return v; } };
    },
    let: (n, cx) => { const t = n.type && ty(n.type), v = comp(n.value, cx, t); if (t) need(v, t); else if (v.lit) err('This number needs a type: write let n: u64 = 0, or 0u64', n.value.at); if (!v.t || v.t === 'never') err('This has no value to keep', n.value.at); own(v); const s = n.slot = bind(cx, n.name, v.t).slot, f = v.f, c = types.has(v.t); return { t: null, f: c ? e => { e[s] = clone(f(e)); } : e => { e[s] = f(e); } }; },
    set: (n, cx) => {
      const to = comp(n.to, cx); if (!to.place) err('Only a variable or a field can be changed', n.at);
      if (cash(to.t) || n.to.k === 'field' && cash(comp(n.to.on, cx).t)) err('Money only moves with .take(n) and .pay(n)', n.at);
      if (to.ro) err('This value is read-only here. Mark the parameter mut to change it', n.at);
      const val = n.op ? comp(n.rhs = { k: 'bin', op: n.op, l: n.to, r: n.value, at: n.at }, cx) : own(need(comp(n.value, cx, to.t), to.t)), f = val.f, c = types.has(to.t);
      if (n.to.k === 'field') { const g = comp(n.to.on, cx).f, k = n.to.name; return { t: null, f: e => { const v = f(e); g(e)[k] = c ? clone(v) : v; } }; }
      if (n.to.k === 'index') { const L = comp(n.to.on, cx), l = L.f, k = comp(n.to.i, cx, 'u64').f, size = BigInt(types.get(L.t).n); return { t: null, f: e => { const v = f(e), o = l(e), x = k(e); if (x < 0n || x >= size) throw new Trap('list position out of range', n.to.at); o[x] = c ? clone(v) : v; } }; }
      const s = look(cx, n.to.name).slot;
      if (/struct|list/.test(types.get(to.t)?.k)) return { t: null, f: e => { Object.assign(e[s], clone(f(e))); } };
      return { t: null, f: e => { e[s] = c ? clone(f(e)) : f(e); } };
    },
    bin: (n, cx, want) => {
      const op = n.op;
      if (op === '&&' || op === '||') { const a = need(comp(n.l, cx, 'bool'), 'bool').f, b = need(comp(n.r, cx, 'bool'), 'bool').f; return { t: 'bool', f: op === '&&' ? e => a(e) && b(e) : e => a(e) || b(e) }; }
      const cmp = BIN[op] === 4, hint = cmp ? undefined : want; let l, r;
      if (vague(n.l)) { r = comp(n.r, cx, hint); l = comp(n.l, cx, r.t); } else { l = comp(n.l, cx, hint); r = comp(n.r, cx, l.t); if (r.t !== l.t && l.lit) l = comp(n.l, cx, r.t); }
      if (l.t !== r.t) err(`Both sides of ${op} must have the same type, but these are ${say(l.t)} and ${say(r.t)}`, n.at);
      const a = l.f, b = r.f, t = l.t;
      if (op === '==' || op === '!=') { if (types.has(t) && !types.get(t).derives.has('Eq')) err(`${t} can’t be compared yet. Add @derive(Eq) above it`, n.at); const c = types.has(t), y = op === '=='; return { t: 'bool', f: c ? e => same(a(e), b(e)) === y : y ? e => a(e) === b(e) : e => a(e) !== b(e), cmp: [a, b] }; }
      if (!isInt(t)) err(`${op} needs whole numbers, but this is ${say(t)}`, n.at);
      if (cmp) return { t: 'bool', cmp: [a, b], f: { '<': e => a(e) < b(e), '<=': e => a(e) <= b(e), '>': e => a(e) > b(e), '>=': e => a(e) >= b(e) }[op] };
      const [lo, hi] = INT[t], at = n.at, fit = v => { if (v < lo || v > hi) throw new Trap(`${t} overflow`, at); return v; }, bits = BigInt(t.slice(1));
      const nz = v => { if (v === 0n) throw new Trap('division by zero', at); return v; }, sh = v => { if (v < 0n || v >= bits) throw new Trap('shift out of range', at); return v; };
      return { t, lit: l.lit && r.lit, f: { '+': e => fit(a(e) + b(e)), '-': e => fit(a(e) - b(e)), '*': e => fit(a(e) * b(e)), '/': e => { const x = a(e); return fit(x / nz(b(e))); }, '%': e => { const x = a(e), y = nz(b(e)); if (y === -1n) fit(-x); return x % y; },
        '&': e => a(e) & b(e), '|': e => a(e) | b(e), '^': e => a(e) ^ b(e), '<<': e => { const x = a(e) << sh(b(e)); return t[0] === 'u' ? BigInt.asUintN(+t.slice(1), x) : BigInt.asIntN(+t.slice(1), x); }, '>>': e => a(e) >> sh(b(e)) }[op] };
    },
    neg: (n, cx, want) => { if (n.value.k === 'int') { const t = isInt(want) ? want : 'i64', v = -n.value.v; if (v < INT[t][0]) err(`${v} doesn’t fit in ${t}`, n.at); return { t, f: () => v, lit: true }; } const x = comp(n.value, cx, want); if (x.t?.[0] !== 'i' || !isInt(x.t)) err('Only signed numbers can be negated', n.at); const f = x.f, [, hi] = INT[x.t]; return { t: x.t, f: e => { const v = -f(e); if (v > hi) throw new Trap(`${x.t} overflow`, n.at); return v; } }; },
    not: (n, cx) => { const f = need(comp(n.value, cx, 'bool'), 'bool').f; return { t: 'bool', f: e => !f(e) }; },
    if: (n, cx, want) => {
      const mark = cx.vars.length, c = need(comp(n.cond, cx, 'bool'), 'bool').f, a = comp(n.a, cx, want); cx.vars.length = mark;
      const b = n.b && comp(n.b, cx, want), g = a.f, h = b?.f;
      const t = !b ? null : a.t === 'never' ? b.t : b.t === 'never' || a.t === b.t ? a.t : want ? err('Both branches need the same type', n.at) : null;
      return { t, moves: a.moves || b?.moves, f: h ? e => c(e) ? g(e) : h(e) : e => { if (c(e)) g(e); } };
    },
    match: (n, cx, want) => {
      const v = comp(n.value, cx), f = v.f, d = types.get(v.t), left = new Set(d?.k === 'enum' ? d.variants.map(x => x.name) : v.t === 'bool' ? ['true', 'false'] : ['anything else']); let t = 'never', open = false, moves = false;
      const arms = n.arms.map(a => {
        const mark = cx.vars.length, ps = a.pats.map(p => pattern(p, v.t, cx, mark)), g = a.guard && need(comp(a.guard, cx, 'bool'), 'bool').f, b = comp(a.body, cx, want); cx.vars.length = mark; moves ||= b.moves;
        if (!g) for (const p of a.pats) if (p.k === 'bind') open = true; else if (p.k === 'lit') left.delete(String(p.v)); else if (p.subs.every(s => s.pat.k === 'bind')) left.delete(p.name);
        if (b.t !== 'never') { if (t === 'never') t = b.t; else if (t !== b.t) { if (want) err(`This arm gives ${say(b.t)}, but the others give ${say(t)}`, a.at); t = null; } }
        return { ps, g, f: b.f };
      });
      if (!open && left.size) err(`This match doesn’t cover ${[...left].join(', ')}`, n.at);
      return { t, moves, f: e => { const x = f(e); for (const a of arms) for (const p of a.ps) if (p(x, e) && (!a.g || a.g(e))) return a.f(e); } };
    },
    is: (n, cx) => { const v = comp(n.value, cx), f = v.f, from = cx.vars.length, ps = n.pats.map(p => pattern(p, v.t, cx, from)); return { t: 'bool', f: e => { const x = f(e); return ps.some(p => p(x, e)); } }; },
    variant: (n, cx, want) => {
      let of = n.of ?? want; if (forms.has(of)) of = types.get(want)?.form === of ? want : guess(forms.get(of), forms.get(of).variants.find(v => v.name === n.name)?.fields ?? [], n.tuple ? n.tuple.map((value, i) => ({ name: String(i), value })) : n.fields ?? [], cx, n.at);
      const d = types.get(of), v = d?.k === 'enum' && d.variants.find(x => x.name === n.name); if (!v) err(d ? `${of} has no variant called ${n.name}` : `Blud can’t tell which enum .${n.name} belongs to`, n.at);
      const given = n.tuple ? n.tuple.map((x, i) => ({ name: v.fields.length === 1 ? v.fields[0].name : String(i), value: x, at: x.at })) : n.fields ?? [];
      const fs = v.fields.map(f => { const g = given.find(x => x.name === f.name) ?? err(`.${n.name} needs ${v.tuple ? v.fields.length + ' value' + (v.fields.length > 1 ? 's' : '') : f.name}`, n.at); return [f.name, own(need(comp(g.value, cx, f.t), f.t)).f]; });
      if (given.length !== fs.length) err(`.${n.name} was given too many values`, n.at);
      n.list = v.fields.map(f => [f.name, given.find(x => x.name === f.name).value]);
      return { t: of, f: e => { const o = { $tag: n.name }; for (const [k, g] of fs) o[k] = clone(g(e)); return o; } };
    },
    new: (n, cx, want) => {
      if (forms.has(n.name)) n.name = types.get(want)?.form === n.name ? want : guess(forms.get(n.name), forms.get(n.name).fields, n.fields, cx, n.at);
      if (cash(n.name)) err(`${n.name} can’t be made. It comes from apply: mut money: ${n.name}`, n.at);
      const d = types.get(n.name); if (d?.k !== 'struct') err(`There’s no struct called ${n.name}`, n.at);
      for (const f of n.fields) if (!d.fields.some(x => x.name === f.name)) err(`${n.name} has no field called ${f.name}`, f.at);
      const rest = n.rest && need(comp(n.rest, cx, n.name), n.name).f, fs = d.fields.map(f => { const g = n.fields.find(x => x.name === f.name); if (!g && !rest) err(`${n.name} also needs ${f.name}`, n.at); return [f.name, g && own(need(comp(g.value, cx, f.t), f.t)).f]; });
      n.list = d.fields.map(f => [f.name, n.fields.find(x => x.name === f.name)?.value]);
      return { t: n.name, f: e => { const r = rest?.(e), o = {}; for (const [k, g] of fs) o[k] = clone(g ? g(e) : r[k]); return o; } };
    },
    fail: (n, cx) => { const fs = cx.fn?.fails ?? []; if (!fs.length) err('This function can’t fail. Add fails { Error } after its parameters', n.at); const own = fs.find(t => types.get(t)?.variants?.some(v => v.name === n.value.name)) ?? fs[0], f = comp(n.value, cx, own).f; return { t: 'never', f: e => { throw new Fail(f(e)); } }; },
    return: (n, cx) => { const r = cx.fn?.ret ?? null, v = n.value && own(need(comp(n.value, cx, r), r)).f; if (!v && r) err(`This should return ${r}`, n.at); return { t: 'never', f: e => { RET.v = v?.(e); throw RET; } }; },
    assert: (n, cx) => { const v = need(comp(n.value, cx, 'bool'), 'bool'), f = v.f, c = v.cmp; return { t: null, f: e => { if (!f(e)) throw new Broken(n, c?.[0](e), c?.[1](e)); } }; },
    while: (n, cx) => { const mark = cx.vars.length, c = need(comp(n.cond, cx, 'bool'), 'bool').f, b = comp(n.body, cx).f; cx.vars.length = mark; return { t: null, f: e => { while (c(e)) if (turn(b, e, n.at)) break; } }; },
    for: (n, cx) => { const mark = cx.vars.length, vague = n.a.k === 'int' && !n.a.suffix; let b = comp(n.b, cx), a = comp(n.a, cx, vague ? b.t : undefined); if (b.lit) b = comp(n.b, cx, a.t); need(b, a.t); if (!isInt(a.t)) err('A range needs whole numbers', n.at); const s = n.slot = bind(cx, n.name, a.t, true).slot, g = comp(n.body, cx).f; cx.vars.length = mark; return { t: null, f: e => { const z = b.f(e) + (n.inc ? 1n : 0n); for (let x = a.f(e); x < z; x++) { e[s] = x; if (turn(g, e, n.at)) break; } } }; },
    break: () => ({ t: 'never', f: () => { throw BRK; } }), continue: () => ({ t: 'never', f: () => { throw CNT; } }),
    call: (n, cx, want) => invoke(n.name, n.args, n, cx, want),
    method: (n, cx, want) => {
      if (n.on.k === 'name' && has(n.on.name + '.' + n.name)) return invoke(n.on.name + '.' + n.name, n.args, n, cx, want);
      if (n.on.k === 'field' && n.on.on.k === 'name' && n.on.on.name === 'std' && n.on.name === 'num' && !look(cx, 'std')) {
        const need2 = { min: 2, max: 2, clamp: 3 }[n.name]; if (!need2) err(`std.num.${n.name} isn’t supported yet`, n.at); if (n.args.length !== need2) err(`std.num.${n.name} takes ${need2} values`, n.at);
        n.num = n.name; const lead = n.args.map(a => comp(a.value, cx)).find(a => !a.lit), t = lead?.t ?? 'i64', [a, b, c] = n.args.map(x => need(comp(x.value, cx, t), t).f);
        return { t, f: { min: e => { const x = a(e), y = b(e); return x < y ? x : y; }, max: e => { const x = a(e), y = b(e); return x > y ? x : y; }, clamp: e => { const x = a(e), l = b(e), h = c(e); return x < l ? l : x > h ? h : x; } }[n.name] };
      }
      const o = comp(n.on, cx), f = o.f, m = /^to_([iu](?:8|16|32|64))$/.exec(n.name);
      if (m && isInt(o.t)) { const t = n.to = m[1], w = +t.slice(1); return { t, f: t[0] === 'u' ? e => BigInt.asUintN(w, f(e)) : e => BigInt.asIntN(w, f(e)) }; }
      if (cash(o.t)) {
        if (n.name !== 'take' && n.name !== 'pay') err(`${o.t} has .take(n), .pay(n) and .held, but no .${n.name}`, n.at); if (!o.place || o.ro) err(`Mark this parameter mut to move money: mut money: ${o.t}`, n.at); if (n.args.length !== 1) err(`.${n.name} takes one amount`, n.at);
        const a = need(comp(n.args[0].value, cx, 'u64'), 'u64', 'An amount').f, at = n.at; n.cash = n.name;
        return { t: null, f: n.name === 'take' ? e => { const v = a(e), m = f(e); if (m.held + v > INT.u64[1]) throw new Trap('u64 overflow', at); m.held += v; } : e => { const v = a(e), m = f(e); if (v > m.held) throw new Trap('paying more than is held', at); m.held -= v; } };
      }
      if (n.name === 'clone') n.copy = true; if (n.name === 'clone') return { t: o.t, f: e => clone(f(e)) };
      const d = types.get(o.t);
      if (d?.k === 'list' && n.name === 'len') { n.len = d.n; return { t: 'u64', f: () => BigInt(d.n) }; }
      if (d?.k === 'text' && n.name === 'len') { n.head = 'len'; return { t: 'u64', f: e => BigInt(new TextEncoder().encode(f(e)).length) }; }
      if (d?.k === 'text' && n.name === 'is_empty') { n.head = 'none'; return { t: 'bool', f: e => !f(e) }; }
      if (d?.form === 'Option' && /^is_(some|none)$/.test(n.name)) { n.head = n.name === 'is_some' ? 'none' : 'some'; const w = n.name === 'is_some' ? 'Some' : 'None'; return { t: 'bool', f: e => f(e).$tag === w }; }
      const fname = has(o.t + '.' + n.name) ? o.t + '.' + n.name : (d?.form ?? '') + '.' + n.name, F = fns.get(fname) ?? makers.get(fname); if (F) return invoke(fname, [{ mut: F.params[0]?.mut, value: n.on, at: n.at }, ...n.args], n, cx, want);
      const ck = /^checked_(add|sub|mul|div)$/.exec(n.name); err(ck ? 'checked_ functions aren’t supported yet. Plain + - * / already stop on overflow' : `${say(o.t)} has no method called ${n.name}`, n.at);
    }
  }; }
  function turn(b, e, at) { if (++fuel > BUDGET) throw new Trap('ran for too long', at); try { b(e); } catch (x) { if (x === BRK) return true; if (x !== CNT) throw x; } return false; }
  function has(n) { return fns.has(n) || makers.has(n); }
  // Works out what each type name of a generic stands for, from the values it was given.
  function match(t, real, g, found) { if (t.el) { const d = types.get(real); if (d?.k === 'list') match(t.el, d.el, g, found); } else if (g.includes(t.name)) found[t.name] ??= real; else if (t.args?.length) { const d = types.get(real); if (d?.form === t.name) t.args.forEach((a, i) => match(a, d.args[i], g, found)); } }
  function vague(x) { return x.k === 'int' && !x.suffix || x.k === 'neg' && x.value.k === 'int' && !x.value.suffix || x.k === 'variant' && !x.of || x.k === 'list' || x.k === 'new' && forms.has(x.name); }
  function learn(g, pairs, cx, at, seed = {}) { const found = { ...seed }; for (const [t, x] of pairs) if (!vague(x)) match(t, comp(x, cx).t, g.g, found); for (const [t, x] of pairs) if (vague(x) && g.g.some(n => !found[n])) try { const r = comp(x, cx); if (!r.lit) match(t, r.t, g.g, found); } catch (e) { if (!(e instanceof SourceError)) throw e; } for (const n of g.g) if (!found[n]) err(`Blud can’t tell what ${n} is here. Give a number its type, such as 5u64`, at); return g.g.map(n => found[n]); }
  function guess(g, fields, given, cx, at) { return fill(g, learn(g, fields.flatMap(f => { const x = given.find(v => v.name === f.name) ?? (fields.length === 1 && given.length === 1 ? given[0] : null); return x ? [[f.type, x.value]] : []; }), cx, at)); }
  function make(name, args, n, cx, want) {
    const d = makers.get(name), seed = {}; if (args.length !== d.params.length) err(`${name} takes ${d.params.length} value${d.params.length === 1 ? '' : 's'}`, n.at); if (want && d.ret) match(d.ret, want, d.g, seed); const list = learn(d, d.params.map((p, i) => [p.type, args[i].value]), cx, n.at, seed), key = `${name}<${list.join(', ')}>`;
    if (!fns.has(key)) { if (fns.size > 300) err('This program needs too many versions of its generic functions', n.at); const F = { d: { ...structuredClone(d), name: key }, run: null, env: Object.fromEntries(d.g.map((g, i) => [g, list[i]])) }, own = env; env = F.env; try { settle(F); } finally { env = own; } fns.set(key, F); } return key;
  }
  function invoke(name, args, n, cx, want) {
    if (!cx.fn) err('Constants can’t call functions yet', n.at); if (makers.has(name)) name = make(name, args, n, cx, want);
    const F = fns.get(name) ?? err(`There’s no function called ${name}`, n.at); if (args.length !== F.params.length) err(`${name} takes ${F.params.length} value${F.params.length === 1 ? '' : 's'}`, n.at);
    for (const t of F.fails) if (!cx.fn?.fails.includes(t)) err(`${name} can fail with ${t}, so this function needs fails { ${t} } too`, n.at);
    const fs = args.map((a, i) => { const p = F.params[i], v = need(comp(a.value, cx, p.t), p.t); if (p.mut) { if (!a.mut) err(`Write mut before this value: ${name} changes it`, a.at); if (!v.place || v.ro) err('This value is read-only here', a.at); } return !p.mut && types.has(p.t) ? e => clone(v.f(e)) : v.f; });
    n.fn = name; n.argv = args;
    return { t: F.ret, f: e => F.run(fs.map(f => f(e))) };
  }
  function pattern(p, t, cx, from = cx.vars.length) {
    p.t = t;
    if (p.k === 'bind') { if (p.name === '_') return () => true; const old = cx.vars.slice(from).find(v => v.name === p.name); if (old && old.t !== t) err(`${p.name} has two different types in this pattern`, p.at); const s = p.slot = (old ?? bind(cx, p.name, t)).slot; return (x, e) => { e[s] = clone(x); return true; }; }
    if (p.k === 'lit') { if (typeof p.v === 'bigint' ? !isInt(t) : t !== 'bool') err(`This pattern doesn’t fit ${say(t)}`, p.at); return x => x === p.v; }
    const d = types.get(t), v = d?.k === 'enum' && d.variants.find(x => x.name === p.name); if (!v) err(`${say(t)} has no variant called ${p.name}`, p.at);
    if ((p.exact || !p.subs.length && v.fields.length) && p.subs.length !== v.fields.length) err(`.${p.name} holds ${v.fields.length} value${v.fields.length === 1 ? '' : 's'}: ${v.fields.map(f => v.tuple ? f.t : f.name).join(', ')}`, p.at);
    const subs = p.subs.map((s, i) => { const f = v.fields.find(f => f.name === s.field) ?? (p.exact && !v.tuple && v.fields.length === 1 && s.field === '0' ? v.fields[0] : err(`.${p.name} has no field called ${s.field}`, p.at)); s.name = f.name; return [f.name, pattern(s.pat, f.t, cx, from)]; });
    return (x, e) => { if (x.$tag !== p.name) return false; for (const [k, q] of subs) if (!q(x[k], e)) return false; return true; };
  }
  function comp(n, cx, want) { const r = C[n.k](n, cx, want); r.at ??= n.at; r.moves ??= r.place; n.t = r.t; if (n.asked && types.get(r.t)?.form === 'Option') err('? on an Option isn’t supported yet. Use ?? or match', n.asked); return r; }
  function look(cx, name) { for (let i = cx.vars.length - 1; i >= 0; i--) if (cx.vars[i].name === name) return cx.vars[i]; }
  function bind(cx, name, t, ro = false) { const v = { name, t, slot: cx.size.n++, ro }; (cx.size.types ??= {})[v.slot] = t; cx.vars.push(v); return v; }
}
const hasAssert = n => !!n && typeof n === 'object' && (n.k === 'assert' || Object.entries(n).some(([k, v]) => k !== 'at' && (Array.isArray(v) ? v.some(hasAssert) : hasAssert(v))));

/* ---------- attacking ---------- */
const rng = seed => { let a = (seed >>> 0) || 1; return n => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) % n; }; };
const numbers = (v, out = []) => { if (typeof v === 'bigint') out.push(v); else if (v && !isKey(v) && typeof v === 'object') for (const k in v) numbers(v[k], out); return out; };

// Who sends each transaction, when the program asks. Person 1 is the one who called start.
export const drawAct = (P, r, near) => { const a = draw(P, P.action, r, near); if (P.signed) a['@by'] = person(1 + r(3)); return a; };
function draw(P, t, r, near) {
  if (t === 'Key') return person(1 + r(3));
  if (t === 'bool') return r(2) === 1;
  if (t === 'str') return ['', 'a', 'b', 'blood', 'x'.repeat(32)][r(5)];
  if (isInt(t)) {
    const [lo, hi] = INT[t], q = r(100), fit = v => v < lo ? lo : v > hi ? hi : v;
    if (q < 35) return fit(BigInt(r(4)));
    if (q < 60 && near.length) return fit(near[r(near.length)] + BigInt(r(3) - 1));
    if (q < 68) return hi - BigInt(r(2));
    if (q < 72) return lo;
    const w = r(Number(t.slice(1)) - (t[0] === 'i' ? 1 : 0)) + 1; let v = 0n; for (let i = 0; i < w; i += 16) v = (v << 16n) | BigInt(r(65536));
    v &= (1n << BigInt(w)) - 1n; return t[0] === 'i' && r(4) === 0 ? fit(-v) : fit(v);
  }
  if (P.types.get(t).k === 'list') return Array.from({ length: P.types.get(t).n }, () => draw(P, P.types.get(t).el, r, near));
  const d = P.types.get(t), v = d.k === 'enum' ? d.variants[r(d.variants.length)] : d, o = d.k === 'enum' ? { $tag: v.name } : {};
  for (const f of v.fields) o[f.name] = draw(P, f.t, r, near);
  return o;
}

// One transaction. A failure undoes everything it did, as on Solana.
function step(P, state, action) {
  const next = clone(state);
  try { P.apply(next, action); } catch (e) {
    if (e instanceof Fail) return { state, rejected: e.value?.$tag ?? 'failed' };
    if (e instanceof Trap) return { state, rejected: e.kind, trap: true, line: e.at.line };
    throw e;
  }
  try { P.check(state, next, action); } catch (e) {
    if (e instanceof Broken) return { state: next, broken: { text: e.node.text, line: e.node.at.line, left: e.l, right: e.r } };
    if (e instanceof Trap) return { state: next, broken: { text: `The rule itself stopped: ${e.kind}`, line: e.at.line, trap: true } };
    if (e instanceof Fail) return { state: next, broken: { text: 'The rule itself failed', line: 1, trap: true } };
    throw e;
  }
  return { state: next };
}
// Runs a list of actions. Returns the index that broke the rule, or -1.
function breaks(P, acts, line) { let s = P.start(); for (let i = 0; i < acts.length; i++) { const r = step(P, s, acts[i]); if (r.broken) return !line || r.broken.line === line ? i : -1; s = r.state; } return -1; }

export function replay(P, acts) {
  let s = P.start(); const out = [];
  for (const a of acts) { const r = step(P, s, a); out.push({ action: a, before: s, after: r.state, rejected: r.rejected, broken: r.broken }); s = r.state; if (r.broken) break; }
  return { start: P.start(), steps: out };
}

function shrink(P, acts, line) {
  let best = acts.slice(0, breaks(P, acts, line) + 1), tries = 0;
  const keep = c => { if (++tries > 6000) return false; const i = breaks(P, c, line); if (i < 0) return false; best = c.slice(0, i + 1); return true; };
  for (let again = true; again && tries < 6000;) {
    again = false;
    for (let n = best.length >> 1; n >= 1; n >>= 1) for (let i = 0; i + n <= best.length;) if (keep([...best.slice(0, i), ...best.slice(i + n)])) again = true; else i++;
    for (let i = 0; i < best.length; i++) {
      const spots = []; (function walk(v, path) { for (const k in v) if (isKey(v[k])) { if (v[k]['#0'] > 1n) spots.push([...path, k, '#0']); } else if (typeof v[k] === 'bigint' || typeof v[k] === 'boolean' || typeof v[k] === 'string' && k !== '$tag' && v[k]) spots.push([...path, k]); else if (typeof v[k] === 'object') walk(v[k], [...path, k]); })(best[i], []);
      for (const path of spots) {
        const get = () => path.reduce((o, k) => o?.[k], best[i]), put = v => { const c = best.map(clone); let o = c[i]; for (const k of path.slice(0, -1)) o = o[k]; o[path.at(-1)] = v; return c; };
        if (path.at(-1) === '#0') { if (get() > 1n && (keep(put(1n)) || get() > 2n && keep(put(2n)))) again = true; continue; }
        if (typeof get() === 'string') { if (keep(put('')) || get() !== 'a' && keep(put('a'))) again = true; continue; }
        if (typeof get() === 'boolean') { if (get() && keep(put(false))) again = true; continue; }
        for (let gap = get(); gap !== undefined && gap !== 0n;) { const v = get(); if (v === undefined || v === 0n) break; const to = v - gap; if ((to < 0n ? -to : to) < (v < 0n ? -v : v) && keep(put(to))) { again = true; gap = get(); } else gap /= 2n; }
      }
    }
  }
  return best;
}

// Every sequence made of small values, shortest first, skipping states already seen.
function* small(P, t) {
  if (t === 'Key') { yield person(1); yield person(2); return; }
  if (t === 'bool') { yield false; yield true; return; }
  if (isInt(t)) { for (const v of [0n, 1n, 2n, 3n]) yield v; return; }
  if (t === 'str') { yield ''; yield 'a'; return; }
  const d = P.types.get(t); if (d.k === 'list') { for (const v of small(P, d.el)) yield Array.from({ length: d.n }, () => clone(v)); return; }
  for (const v of d.k === 'enum' ? d.variants : [d]) { const base = d.k === 'enum' ? { $tag: v.name } : {}; yield* (function* fill(i, o) { if (i === v.fields.length) { yield clone(o); return; } for (const x of small(P, v.fields[i].t)) yield* fill(i + 1, { ...o, [v.fields[i].name]: x }); })(0, base); }
}
const key = v => typeof v === 'string' ? JSON.stringify(v) : typeof v === 'object' ? '{' + Object.values(v).map(key).join() + '}' : String(v);
export function explore(P, { depth = 6, states = 20000, ms = 700, line } = {}) {
  const acts = []; let capped = (function some(t, seen = new Set()) { const d = P.types.get(t); if (!d || seen.has(t)) return false; seen.add(t); return d.k === 'list' || d.k === 'text' || (d.k === 'enum' ? d.variants : [d]).some(v => v.fields.some(f => some(f.t, seen))); })(P.action); for (const a of small(P, P.action)) for (const by of P.signed ? [1, 2] : [0]) { if (acts.length >= 300) { capped = true; break; } acts.push(by ? { ...a, '@by': person(by) } : a); }
  const seen = new Set([key(P.start())]), end = Date.now() + ms; let edge = [{ s: P.start(), path: null }];
  for (let d = 1; d <= depth && edge.length; d++) {
    const next = [];
    for (const n of edge) for (const a of acts) {
      const r = step(P, n.s, a), path = { a, up: n.path };
      if (r.broken && (!line || r.broken.line === line)) { const out = []; for (let q = path; q; q = q.up) out.unshift(q.a); return { found: out, depth: d, capped }; }
      if (r.broken || r.rejected) continue;
      const k = key(r.state); if (!seen.has(k)) { seen.add(k); next.push({ s: r.state, path }); }
      if (seen.size > states || Date.now() > end) return { found: null, depth: d - 1, capped };
    }
    edge = next;
  }
  return { found: null, depth: edge.length ? depth : Infinity, capped };
}

// A running attack. Call run(ms) again and again; it returns what is known so far.
export function attack(P, seed = 1) {
  const r = rng(seed), A = P.types.get(P.action), T = { runs: 0, sent: 0, kinds: Object.fromEntries(A.variants.map(v => [v.name, { ok: 0, no: 0 }])), reasons: {} };
  let found = null;
  return {
    stats: T,
    run(ms, maxRuns = Infinity) {
      const end = Date.now() + ms;
      while (!found && T.runs < maxRuns) {
        T.runs++; const n = 1 + r(24), acts = []; let s = P.start();
        for (let i = 0; i < n; i++) {
          const a = drawAct(P, r, numbers(s)); acts.push(a); const q = step(P, s, a); T.sent++;
          if (q.rejected) { T.kinds[a.$tag].no++; T.reasons[q.rejected] = (T.reasons[q.rejected] ?? 0) + 1; } else T.kinds[a.$tag].ok++;
          s = q.state; if (q.broken) { found = { acts, line: q.broken.line }; break; }
        }
        if ((T.runs & 15) === 0 && Date.now() >= end) break;
      }
      if (!found) return { done: T.runs >= maxRuns };
      let best = shrink(P, found.acts, found.line);
      const e = explore(P, { depth: best.length, line: found.line }), tidy = e.found && e.found.length <= best.length; // same length: prefer the one made of the first, smallest values
      if (tidy) best = e.found;
      // true only when every shorter sequence of small values was tried
      return { done: true, found: { original: found.acts, acts: best, proven: !e.capped && (!!e.found || e.depth >= best.length - 1) } };
    }
  };
}

/* ---------- showing ---------- */
export const showAction = a => { const k = Object.keys(a).filter(x => x !== '$tag' && x !== '@by'); if (!k.length) return `.${a.$tag}`; return /^\d+$/.test(k[0]) ? `.${a.$tag}(${k.map(x => show(a[x])).join(', ')})` : `.${a.$tag} { ${k.map(x => `${x}: ${show(a[x])}`).join(', ')} }`; };
const WHO = ['nobody', 'Alice', 'Bob', 'Carol'];
export const who = a => a['@by'] ? show(a['@by']) : null;
export const show = v => Array.isArray(v) ? `[${v.map(show).join(', ')}]` : typeof v === 'string' ? JSON.stringify(v) : isKey(v) ? WHO[v['#0']] ?? 'someone' : typeof v === 'object' && v ? '$tag' in v ? showAction(v) : `{ ${Object.entries(v).map(([k, x]) => `${k === '@held' ? 'money held' : k}: ${show(x)}`).join(', ')} }` : String(v);
export function asTest(P, acts, name = 'shortest attack') {
  const Cash = P.money && P.money[0].toUpperCase() + P.money.slice(1), cash = Cash ? ', mut money' : '', last = acts.length - 1, sign = a => P.signed ? ', ' + who(a).toLowerCase() : '', extra = [', action', acts[last] && sign(acts[last]), ', money'].slice(0, P.checkArity - 2).join('');
  const uses = new Set(P.signed ? ['alice', ...acts.map(a => who(a).toLowerCase())] : []), code = x => x.replace(/\b(Alice|Bob|Carol)\b/g, m => { uses.add(m.toLowerCase()); return m.toLowerCase(); });
  const body = acts.map((a, i) => { const c = code(showAction(a)); return i === last ? `    let before = v\n    let action: ${P.action} = ${c}\n    apply(mut v, action${sign(a)}${cash})?\n    check(before, v${extra})` : `    apply(mut v, ${c}${sign(a)}${cash})?`; }).join('\n');
  const people = [...uses].map(n => `    let ${n} = Key { a: ${WHO.findIndex(w => w.toLowerCase() === n)}, b: 0, c: 0, d: 0 }\n`).join('');
  return `${people ? '// Key is Blud’s own type. Outside Blud, define it: struct Key { a: u64, b: u64, c: u64, d: u64 }\n' : ''}${Cash ? `// So is ${Cash}: struct ${Cash} { held: u64 }, where take(n) adds to held and pay(n) subtracts\n` : ''}test "${name}" {\n${people}${Cash ? `    let money = ${Cash} { held: 0 }\n` : ''}    let v = start(${P.startsSigned ? 'alice' : ''})\n${body}\n}\n`;
}
