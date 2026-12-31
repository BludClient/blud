// Writes a TypeScript client for a compiled program. It needs only @solana/web3.js.
// Names the client or TypeScript already uses. An action or value with one of these gets a longer name.
const TAKEN = new Set('start create send int many text str u64 openTokens tokensOf authorityOf moneyHeld program programId state by mint connection payer data Buffer PublicKey arguments await break case catch class const continue debugger default delete do else enum eval export extends false finally for function if implements import in instanceof interface let new null package private protected public return static super switch this throw true try typeof var void while with yield'.split(' '));
export const actionName = n => { n = n[0].toLowerCase() + n.slice(1); return TAKEN.has(n) ? n + 'Action' : n; }, valueName = n => TAKEN.has(n) ? n + 'Value' : n;
export function makeClient(idl) {
  const up = s => s[0].toUpperCase() + s.slice(1), types = new Map(idl.types.map(t => [t.name, t]));
  const ts = t => t.list ? `${ts(t.list)}[]` : t === 'str' ? 'string' : t.defined ? t.defined === 'Key' ? 'PublicKey' : t.defined : t === 'bool' ? 'boolean' : /64/.test(t) ? 'bigint' : 'number';
  const prop = n => /^\d/.test(n) ? `value${n === '0' ? '' : n}` : n, obj = fs => fs.map(f => `${prop(f.name)}: ${ts(f.type)}`).join('; ');
  const name = up(idl.name), signer = idl.instructions[0].accounts.length > 1, M = idl.money, token = M === 'token';
  const defs = idl.types.map(t => t.kind === 'struct' ? `export interface ${t.name} { ${obj(t.fields)} }` : `export type ${t.name} =${t.variants.map(v => `\n  | { kind: '${v.name}'${v.fields.length ? '; ' + obj(v.fields) : ''} }`).join('') || ' never'};`).join('\n');
  const slots = t => { if (t.list) return t.length * slots(t.list); if (t === 'str') return 5; if (!t.defined) return 1; if (t.defined === 'Key') return 4; const d = types.get(t.defined), sum = fs => fs.reduce((n, f) => n + slots(f.type), 0); return d.kind === 'struct' ? Math.max(1, sum(d.fields)) : 1 + Math.max(0, ...d.variants.map(v => sum(v.fields))); };
  const put = (t, x) => t.list ? `...many(${x}, ${t.length}, v => [${put(t.list, 'v')}])` : t === 'str' ? `...text(${x})` : t.defined ? t.defined === 'Key' ? `...${x}.toBytes()` : `...put${t.defined}(${x})` : t === 'bool' ? `${x} ? 1 : 0` : `...int(${x}, ${+t.slice(1) / 8})`;
  const get = (t, o, k = 0) => t.list ? `Array.from({ length: ${t.length} }, (_, i${k || ''}) => ${get(t.list, `${o} + i${k || ''} * ${8 * slots(t.list)}`, k + 1)})` : t === 'str' ? `str(d, ${o})` : t.defined ? t.defined === 'Key' ? `new PublicKey(d.slice(${o}, ${o} + 32))` : `get${t.defined}(d, ${o})` : t === 'bool' ? `u64(d, ${o}) !== 0n` : t === 'u64' ? `u64(d, ${o})` : t === 'i64' ? `BigInt.asIntN(64, u64(d, ${o}))` : t[0] === 'i' ? `Number(BigInt.asIntN(64, u64(d, ${o})))` : `Number(u64(d, ${o}))`;
  const read = (fs, o) => fs.map(f => { const s = `${prop(f.name)}: ${get(f.type, o ? `o + ${o}` : 'o')}`; o += 8 * slots(f.type); return s; }).join(', ');
  const need = new Set(), mark = t => { if (t.list) return mark(t.list); if (t.defined && t.defined !== 'Key' && !need.has(t.defined)) { need.add(t.defined); const d = types.get(t.defined); for (const f of d.kind === 'struct' ? d.fields : d.variants.flatMap(v => v.fields)) mark(f.type); } };
  for (const i of idl.instructions) i.args.forEach(a => mark(a.type)); const writers = [...need]; need.clear(); mark({ defined: idl.state.type }); const readers = [...need];
  const W = writers.map(n => { const d = types.get(n); return d.kind === 'struct' ? `const put${n} = (v: ${n}): number[] => [${d.fields.map(f => put(f.type, 'v.' + prop(f.name))).join(', ')}];` : `const put${n} = (v: ${n}): number[] => {\n  switch (v.kind) {\n${d.variants.map((v, i) => `    case '${v.name}': return [${[i, ...v.fields.map(f => put(f.type, 'v.' + prop(f.name)))].join(', ')}];`).join('\n')}\n  }\n};`; });
  const R = readers.map(n => { const d = types.get(n); return d.kind === 'struct' ? `const get${n} = (d: Uint8Array, o: number): ${n} => ({ ${read(d.fields, 0)} });` : `const get${n} = (d: Uint8Array, o: number): ${n} => {\n  switch (Number(u64(d, o))) {\n${d.variants.map((v, i) => `    case ${i}: return { kind: '${v.name}'${v.fields.length ? ', ' + read(v.fields, 8) : ''} };`).join('\n')}\n    default: throw new Error('Unknown ${n}');\n  }\n};`; });
  const fns = idl.instructions.slice(1).map(i => `export const ${actionName(i.name)} = (program: PublicKey, state: PublicKey${signer ? ', by: PublicKey' : ''}${token ? ', mint: PublicKey' : ''}${i.args.map(a => `, ${valueName(a.name)}: ${ts(a.type)}`).join('')}) =>\n  send(program, state, ${signer ? 'by' : 'null'}, ${token ? 'mint, ' : ''}[${[i.tag, ...i.args.map(a => put(a.type, valueName(a.name)))].join(', ')}]);`);
  return `// Made by Blud from ${idl.state.type}. Don't edit: build it again instead.
import { Connection, PublicKey, SystemProgram, TransactionInstruction } from '@solana/web3.js';

${defs}

/** Bytes the state account needs. */
export const SPACE = ${idl.state.space};
export const ERRORS: Record<number, string> = {
${idl.errors.map(e => `  ${e.code}: ${JSON.stringify(e.name ?? e.message)},`).join('\n')}
};

const int = (v: number | bigint, size: number): number[] => {
  const bits = size * 8, n = BigInt(v);
  if (n !== BigInt.asUintN(bits, n) && n !== BigInt.asIntN(bits, n)) throw new RangeError(\`\${v} does not fit in \${bits} bits\`);
  return Array.from({ length: size }, (_, i) => Number((BigInt.asUintN(bits, n) >> BigInt(8 * i)) & 255n));
};
const many = <T>(v: T[], length: number, put: (v: T) => number[]): number[] => {
  if (v.length !== length) throw new RangeError(\`This list needs exactly \${length} values\`);
  return v.flatMap(put);
};
const text = (v: string): number[] => {
  const b = new TextEncoder().encode(v);
  if (b.length > 32) throw new RangeError('Text can hold up to 32 bytes');
  return [b.length, ...b, ...new Array(32 - b.length).fill(0)];
};
const str = (d: Uint8Array, o: number) => new TextDecoder().decode(d.slice(o + 8, o + 8 + Number(u64(d, o))));
const u64 = (d: Uint8Array, o: number) => new DataView(d.buffer, d.byteOffset, d.byteLength).getBigUint64(o, true);
${[...W, ...R].join('\n')}
${token ? `const TOKENS = new PublicKey('TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA'), HOLDERS = new PublicKey('ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL');
/** The usual token account of an owner. */
export const tokensOf = (owner: PublicKey, mint: PublicKey) => PublicKey.findProgramAddressSync([owner.toBytes(), TOKENS.toBytes(), mint.toBytes()], HOLDERS)[0];
/** The address that signs for the program's tokens, and its bump. */
export const authorityOf = (program: PublicKey, state: PublicKey) => PublicKey.findProgramAddressSync([state.toBytes()], program);
const openTokens = (payer: PublicKey, owner: PublicKey, mint: PublicKey) => new TransactionInstruction({
  programId: HOLDERS,
  keys: [{ pubkey: payer, isSigner: true, isWritable: true }, { pubkey: tokensOf(owner, mint), isSigner: false, isWritable: true }, ...[owner, mint, SystemProgram.programId, TOKENS].map(pubkey => ({ pubkey, isSigner: false, isWritable: false }))],
  data: Buffer.from([1]),
});
` : ''}const send = (programId: PublicKey, state: PublicKey, by: PublicKey${signer ? '' : ' | null'}, ${token ? 'mint: PublicKey, ' : ''}data: number[]) => new TransactionInstruction({
  programId,
  keys: [{ pubkey: state, isSigner: false, isWritable: true }, ...(by ? [{ pubkey: by, isSigner: true, isWritable: ${M === 'sol'} }] : [])${{ sol: `, { pubkey: SystemProgram.programId, isSigner: false, isWritable: false }`, token: `,
    { pubkey: tokensOf(by, mint), isSigner: false, isWritable: true }, { pubkey: tokensOf(authorityOf(programId, state)[0], mint), isSigner: false, isWritable: true },
    { pubkey: authorityOf(programId, state)[0], isSigner: false, isWritable: false }, { pubkey: TOKENS, isSigner: false, isWritable: false }` }[M] ?? ''}],
  data: Buffer.from(data),
});

/** Makes the state account and starts it. Sign with payer and state${signer ? ', plus by' : ''}. */
export const create = async (connection: Connection, program: PublicKey, payer: PublicKey, state: PublicKey${signer ? ', by: PublicKey' : ''}${token ? ', mint: PublicKey' : ''}) => [
  SystemProgram.createAccount({ fromPubkey: payer, newAccountPubkey: state, lamports: await connection.getMinimumBalanceForRentExemption(SPACE), space: SPACE, programId: program }),
${token ? '  openTokens(payer, authorityOf(program, state)[0], mint),\n  openTokens(payer, by, mint),\n' : ''}  start(program, state${signer ? ', by' : ''}${token ? ', mint' : ''}),
];
export const start = (program: PublicKey, state: PublicKey${signer ? ', by: PublicKey' : ''}${token ? ', mint: PublicKey' : ''}) => send(program, state, ${signer ? 'by' : 'null'}, ${token ? 'mint, [0, authorityOf(program, state)[1]]' : '[0]'});
${fns.join('\n')}

/** Reads the state from an account's data. */
export const decode${name} = (data: Uint8Array): ${idl.state.type} => get${idl.state.type}(data, ${idl.state.header});
${M ? `/** ${token ? 'Tokens' : 'Lamports'} the program holds. */
export const moneyHeld = (data: Uint8Array): bigint => u64(data, 8);
` : ''}`;
}
