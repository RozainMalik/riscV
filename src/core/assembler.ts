/**
 * Two-pass RV32IM assembler.
 *
 * Pass 1 walks the source, assigns addresses to labels and sizes every
 * statement (pseudo-instructions may expand to more than one word).
 * Pass 2 resolves symbols, expands pseudo-instructions and encodes each
 * instruction into its 32-bit machine word.
 *
 * Syntax is GNU/RARS-style. Commas between operands are optional, so the
 * whitespace-separated syntax of the original C++ simulator still assembles.
 */
import { decode, disassemble, encode } from './encoding';
import { DATA_BASE, isRegisterName, parseRegister, SPEC_BY_NAME, TEXT_BASE } from './isa';

export interface AsmMessage {
  line: number;
  message: string;
}

export interface TextEntry {
  addr: number;
  word: number;
  /** 1-based source line that produced this word. */
  line: number;
  /** Original source text (only set on the first word of an expansion). */
  source: string;
  /** Canonical disassembly of the encoded word. */
  basic: string;
}

export interface Program {
  text: TextEntry[];
  textBase: number;
  textEnd: number;
  data: Uint8Array;
  dataBase: number;
  symbols: Map<string, number>;
  entry: number;
  addrToIndex: Map<number, number>;
  lineToAddrs: Map<number, number[]>;
}

export type AssembleResult =
  | { ok: true; program: Program; warnings: AsmMessage[] }
  | { ok: false; errors: AsmMessage[]; warnings: AsmMessage[] };

class AsmError extends Error {}
const fail = (msg: string): never => {
  throw new AsmError(msg);
};

interface Stmt {
  line: number;
  raw: string;
  op: string;
  args: string[];
  addr: number;
  size: number;
}

interface DataItem {
  line: number;
  addr: number;
  size: 1 | 2 | 4;
  expr: string;
}

type Resolver = (name: string) => number | null;

// ---------------------------------------------------------------------------
// Lexing helpers

function stripComment(line: string): string {
  let quote: string | null = null;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quote) {
      if (c === '\\') i++;
      else if (c === quote) quote = null;
      continue;
    }
    if (c === '"' || c === "'") quote = c;
    else if (c === '#' || c === ';') return line.slice(0, i);
    else if (c === '/' && line[i + 1] === '/') return line.slice(0, i);
  }
  return line;
}

/** Split operands on commas/whitespace, keeping quoted strings and (...) groups intact. */
function tokenize(s: string): string[] {
  const out: string[] = [];
  let cur = '';
  let depth = 0;
  let quote: string | null = null;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quote) {
      cur += c;
      if (c === '\\' && i + 1 < s.length) cur += s[++i];
      else if (c === quote) quote = null;
      continue;
    }
    if (c === '"' || c === "'") {
      quote = c;
      cur += c;
      continue;
    }
    if (c === '(') depth++;
    if (c === ')') depth--;
    if (depth === 0 && (c === ',' || /\s/.test(c))) {
      if (cur) out.push(cur);
      cur = '';
      continue;
    }
    cur += c;
  }
  if (cur) out.push(cur);
  // Merge "imm (reg)" written with a space back into "imm(reg)".
  const merged: string[] = [];
  for (const t of out) {
    const prev = merged[merged.length - 1];
    if (t.startsWith('(') && prev !== undefined && !isRegisterName(prev) && !prev.endsWith(')')) {
      merged[merged.length - 1] = prev + t;
    } else merged.push(t);
  }
  return merged;
}

const ESCAPES: Record<string, string> = { n: '\n', t: '\t', r: '\r', '0': '\0', '\\': '\\', '"': '"', "'": "'" };

function parseStringLiteral(tok: string): string {
  if (tok.length < 2 || tok[0] !== '"' || tok[tok.length - 1] !== '"') fail(`Expected a string literal, got ${tok}`);
  let out = '';
  for (let i = 1; i < tok.length - 1; i++) {
    const c = tok[i];
    if (c !== '\\') {
      out += c;
      continue;
    }
    const n = tok[++i];
    if (n === 'x') {
      out += String.fromCharCode(parseInt(tok.slice(i + 1, i + 3), 16));
      i += 2;
    } else out += ESCAPES[n] ?? n;
  }
  return out;
}

function parseNumber(tok: string): number | null {
  const t = tok.trim();
  if (/^'(\\.|[^\\'])'$/.test(t)) {
    const body = t.slice(1, -1);
    return body.length === 2 ? (ESCAPES[body[1]] ?? body[1]).charCodeAt(0) : body.charCodeAt(0);
  }
  const m = /^([+-]?)(0x[0-9a-f_]+|0b[01_]+|\d+)$/i.exec(t);
  if (!m) return null;
  const body = m[2].replace(/_/g, '').toLowerCase();
  let v: number;
  if (body.startsWith('0x')) v = parseInt(body.slice(2), 16);
  else if (body.startsWith('0b')) v = parseInt(body.slice(2), 2);
  else v = parseInt(body, 10);
  if (v > 0xffffffff) fail(`Number ${tok} does not fit in 32 bits`);
  return m[1] === '-' ? -v : v;
}

const SYMBOL_RE = /^[A-Za-z_.$][\w.$]*$/;

/**
 * Evaluate an operand expression: number, symbol, symbol±number, %hi(x), %lo(x).
 * Returns null when a symbol is not (yet) defined.
 */
function evalExpr(tok: string, resolve: Resolver): number | null {
  const t = tok.trim();
  const rel = /^%(hi|lo)\((.+)\)$/i.exec(t);
  if (rel) {
    const v = evalExpr(rel[2], resolve);
    if (v === null) return null;
    const hi = ((v + 0x800) >>> 12) & 0xfffff;
    return rel[1].toLowerCase() === 'hi' ? hi : (v - (hi << 12)) | 0;
  }
  const n = parseNumber(t);
  if (n !== null) return n;
  const m = /^([A-Za-z_.$][\w.$]*)\s*([+-])\s*(.+)$/.exec(t);
  if (m) {
    const base = resolve(m[1]);
    const off = parseNumber(m[3]);
    if (off === null) fail(`Invalid offset in expression ${tok}`);
    return base === null ? null : base + (m[2] === '-' ? -off! : off!);
  }
  if (SYMBOL_RE.test(t)) return resolve(t);
  return fail(`Invalid operand "${tok}"`);
}

// ---------------------------------------------------------------------------
// Operand helpers

function reg(tok: string | undefined): number {
  if (tok === undefined) fail('Missing register operand');
  const r = parseRegister(tok!);
  if (r === null) fail(`"${tok}" is not a register (use x0–x31 or ABI names like a0, sp, t1)`);
  return r!;
}

function checkRange(v: number, bits: number, what: string): number {
  const min = -(2 ** (bits - 1));
  const max = 2 ** (bits - 1) - 1;
  if (v < min || v > max) fail(`${what} ${v} out of range [${min}, ${max}]`);
  return v;
}

function argCount(op: string, args: string[], ...allowed: number[]) {
  if (!allowed.includes(args.length))
    fail(`"${op}" expects ${allowed.join(' or ')} operand${allowed[0] === 1 ? '' : 's'}, got ${args.length}`);
}

function parseMem(tok: string, value: (t: string) => number): { imm: number; rs1: number } | null {
  const m = /^(.*)\(\s*([^()]+?)\s*\)$/.exec(tok.trim());
  if (!m || !isRegisterName(m[2])) return null;
  const imm = m[1].trim() === '' ? 0 : value(m[1]);
  return { imm, rs1: reg(m[2]) };
}

// ---------------------------------------------------------------------------
// Expansion: turn one source statement into basic (real) instructions.

interface Basic {
  name: string;
  rd?: number;
  rs1?: number;
  rs2?: number;
  imm?: number;
}

const LOADS = new Set(['lb', 'lh', 'lw', 'lbu', 'lhu']);
const STORES = new Set(['sb', 'sh', 'sw']);
const BRANCH_ALIASES: Record<string, [string, boolean]> = {
  // name -> [real op, swap operands]
  bgt: ['blt', true],
  ble: ['bge', true],
  bgtu: ['bltu', true],
  bleu: ['bgeu', true],
};
const BRANCH_ZERO: Record<string, [string, 'rs-0' | '0-rs']> = {
  beqz: ['beq', 'rs-0'],
  bnez: ['bne', 'rs-0'],
  bgez: ['bge', 'rs-0'],
  bltz: ['blt', 'rs-0'],
  blez: ['bge', '0-rs'],
  bgtz: ['blt', '0-rs'],
};

function splitHiLo(offset: number): [number, number] {
  const hi = ((offset + 0x800) >> 12) & 0xfffff;
  const lo = (offset - (hi << 12)) | 0;
  return [hi, lo];
}

/**
 * @param final true in pass 2: unresolved symbols become errors.
 * @param size  pass-1 size, so pass 2 emits exactly the same number of words.
 */
function expand(op: string, args: string[], pc: number, resolve: Resolver, final: boolean, size?: number): Basic[] {
  const value = (tok: string, what = 'symbol'): number => {
    const v = evalExpr(tok, resolve);
    if (v === null) {
      if (final) fail(`Undefined ${what} "${tok}"`);
      return 0;
    }
    return v;
  };
  const target = (tok: string, bits: number): number => {
    // Numeric operands are raw PC-relative offsets; symbols are absolute addresses.
    const n = parseNumber(tok);
    const off = n !== null ? n : value(tok, 'label') - pc;
    if (final) {
      if (off % 2 !== 0) fail(`Branch/jump offset ${off} must be even`);
      checkRange(off, bits, 'Branch/jump offset');
    }
    return off;
  };
  const imm12 = (tok: string) => checkRange(value(tok) | 0, 12, 'Immediate');

  // --- real instructions -------------------------------------------------
  const spec = SPEC_BY_NAME.get(op);
  if (spec && !LOADS.has(op) && !STORES.has(op) && op !== 'jal' && op !== 'jalr') {
    switch (spec.kind) {
      case 'alu':
      case 'mul':
        argCount(op, args, 3);
        return [{ name: op, rd: reg(args[0]), rs1: reg(args[1]), rs2: reg(args[2]) }];
      case 'aluImm':
        argCount(op, args, 3);
        return [{ name: op, rd: reg(args[0]), rs1: reg(args[1]), imm: imm12(args[2]) }];
      case 'shiftImm': {
        argCount(op, args, 3);
        const sh = value(args[2]);
        if (sh < 0 || sh > 31) fail(`Shift amount ${sh} out of range [0, 31]`);
        return [{ name: op, rd: reg(args[0]), rs1: reg(args[1]), imm: sh }];
      }
      case 'branch':
        argCount(op, args, 3);
        return [{ name: op, rs1: reg(args[0]), rs2: reg(args[1]), imm: target(args[2], 13) }];
      case 'lui':
      case 'auipc': {
        argCount(op, args, 2);
        const v = value(args[1]);
        if (v < -(2 ** 19) || v > 0xfffff) fail(`Upper immediate ${v} out of range [0, 0xfffff]`);
        return [{ name: op, rd: reg(args[0]), imm: v & 0xfffff }];
      }
      case 'system':
      case 'fence':
        return [{ name: op }];
    }
  }

  if (LOADS.has(op)) {
    argCount(op, args, 2);
    const rd = reg(args[0]);
    const mem = parseMem(args[1], value);
    if (mem) return [{ name: op, rd, rs1: mem.rs1, imm: checkRange(mem.imm, 12, 'Offset') }];
    // lw rd, label  ->  auipc rd, hi ; lw rd, lo(rd)
    const [hi, lo] = splitHiLo(value(args[1], 'label') - pc);
    return [{ name: 'auipc', rd, imm: hi }, { name: op, rd, rs1: rd, imm: lo }];
  }
  if (STORES.has(op)) {
    argCount(op, args, 2, 3);
    const rs2 = reg(args[0]);
    const mem = parseMem(args[1], value);
    if (mem && args.length === 2) return [{ name: op, rs2, rs1: mem.rs1, imm: checkRange(mem.imm, 12, 'Offset') }];
    if (args.length !== 3) fail(`Storing to a label needs a temporary register: ${op} rs, label, rt`);
    const rt = reg(args[2]);
    const [hi, lo] = splitHiLo(value(args[1], 'label') - pc);
    return [{ name: 'auipc', rd: rt, imm: hi }, { name: op, rs2, rs1: rt, imm: lo }];
  }
  if (op === 'jal') {
    argCount(op, args, 1, 2);
    if (args.length === 1) return [{ name: 'jal', rd: 1, imm: target(args[0], 21) }];
    return [{ name: 'jal', rd: reg(args[0]), imm: target(args[1], 21) }];
  }
  if (op === 'jalr') {
    argCount(op, args, 1, 2, 3);
    if (args.length === 1) return [{ name: 'jalr', rd: 1, rs1: reg(args[0]), imm: 0 }];
    const rd = reg(args[0]);
    if (args.length === 3) return [{ name: 'jalr', rd, rs1: reg(args[1]), imm: imm12(args[2]) }];
    const mem = parseMem(args[1], value);
    if (mem) return [{ name: 'jalr', rd, rs1: mem.rs1, imm: checkRange(mem.imm, 12, 'Offset') }];
    return [{ name: 'jalr', rd, rs1: reg(args[1]), imm: 0 }];
  }

  // --- pseudo-instructions ------------------------------------------------
  switch (op) {
    case 'nop':
      argCount(op, args, 0);
      return [{ name: 'addi', rd: 0, rs1: 0, imm: 0 }];
    case 'li': {
      argCount(op, args, 2);
      const rd = reg(args[0]);
      const raw = evalExpr(args[1], resolve);
      if (raw === null && final) fail(`Undefined symbol "${args[1]}"`);
      const v = (raw ?? 0x7fffffff) | 0; // unknown in pass 1 => assume long form
      if (v >= -2048 && v <= 2047 && size !== 2) return [{ name: 'addi', rd, rs1: 0, imm: v }];
      const [hi, lo] = splitHiLo(v);
      return [{ name: 'lui', rd, imm: hi }, { name: 'addi', rd, rs1: rd, imm: lo }];
    }
    case 'la': {
      argCount(op, args, 2);
      const rd = reg(args[0]);
      const [hi, lo] = splitHiLo(value(args[1], 'label') - pc);
      return [{ name: 'auipc', rd, imm: hi }, { name: 'addi', rd, rs1: rd, imm: lo }];
    }
    case 'mv':
      argCount(op, args, 2);
      return [{ name: 'addi', rd: reg(args[0]), rs1: reg(args[1]), imm: 0 }];
    case 'not':
      argCount(op, args, 2);
      return [{ name: 'xori', rd: reg(args[0]), rs1: reg(args[1]), imm: -1 }];
    case 'neg':
      argCount(op, args, 2);
      return [{ name: 'sub', rd: reg(args[0]), rs1: 0, rs2: reg(args[1]) }];
    case 'seqz':
      argCount(op, args, 2);
      return [{ name: 'sltiu', rd: reg(args[0]), rs1: reg(args[1]), imm: 1 }];
    case 'snez':
      argCount(op, args, 2);
      return [{ name: 'sltu', rd: reg(args[0]), rs1: 0, rs2: reg(args[1]) }];
    case 'sltz':
      argCount(op, args, 2);
      return [{ name: 'slt', rd: reg(args[0]), rs1: reg(args[1]), rs2: 0 }];
    case 'sgtz':
      argCount(op, args, 2);
      return [{ name: 'slt', rd: reg(args[0]), rs1: 0, rs2: reg(args[1]) }];
    case 'j':
    case 'tail':
      argCount(op, args, 1);
      return [{ name: 'jal', rd: 0, imm: target(args[0], 21) }];
    case 'call':
      argCount(op, args, 1);
      return [{ name: 'jal', rd: 1, imm: target(args[0], 21) }];
    case 'jr':
      argCount(op, args, 1);
      return [{ name: 'jalr', rd: 0, rs1: reg(args[0]), imm: 0 }];
    case 'ret':
      argCount(op, args, 0);
      return [{ name: 'jalr', rd: 0, rs1: 1, imm: 0 }];
  }
  if (op in BRANCH_ALIASES) {
    argCount(op, args, 3);
    const [real, swap] = BRANCH_ALIASES[op];
    const a = reg(args[0]);
    const b = reg(args[1]);
    return [{ name: real, rs1: swap ? b : a, rs2: swap ? a : b, imm: target(args[2], 13) }];
  }
  if (op in BRANCH_ZERO) {
    argCount(op, args, 2);
    const [real, order] = BRANCH_ZERO[op];
    const rs = reg(args[0]);
    const off = target(args[1], 13);
    return [order === 'rs-0' ? { name: real, rs1: rs, rs2: 0, imm: off } : { name: real, rs1: 0, rs2: rs, imm: off }];
  }
  return fail(`Unknown instruction "${op}"`);
}

// ---------------------------------------------------------------------------

export function assemble(source: string): AssembleResult {
  const errors: AsmMessage[] = [];
  const warnings: AsmMessage[] = [];
  const symbols = new Map<string, number>();
  const symbolLines = new Map<string, number>();
  const stmts: Stmt[] = [];
  const dataItems: DataItem[] = [];
  const dataBytes: number[] = [];

  let seg: 'text' | 'data' = 'text';
  let textPc = TEXT_BASE;
  let dataPc = DATA_BASE;
  /** Data labels that have not been followed by content yet (re-pointed on auto-align). */
  let pendingDataLabels: string[] = [];

  const resolvePass1: Resolver = (n) => symbols.get(n) ?? null;
  const lines = source.split(/\r?\n/);

  const alignData = (n: number) => {
    const aligned = Math.ceil(dataPc / n) * n;
    while (dataPc < aligned) {
      dataBytes.push(0);
      dataPc++;
    }
    for (const l of pendingDataLabels) symbols.set(l, dataPc);
  };
  const emitData = (bytes: number[]) => {
    for (const b of bytes) dataBytes.push(b & 0xff);
    dataPc += bytes.length;
    pendingDataLabels = [];
  };

  // ---------------- Pass 1 ----------------
  lines.forEach((rawLine, idx) => {
    const lineNo = idx + 1;
    try {
      let text = stripComment(rawLine).trim();
      let m: RegExpExecArray | null;
      while ((m = /^([A-Za-z_.$][\w.$]*)\s*:/.exec(text))) {
        const name = m[1];
        if (symbols.has(name)) fail(`Label "${name}" already defined on line ${symbolLines.get(name)}`);
        symbols.set(name, seg === 'text' ? textPc : dataPc);
        symbolLines.set(name, lineNo);
        if (seg === 'data') pendingDataLabels.push(name);
        text = text.slice(m[0].length).trim();
      }
      if (!text) return;

      const sp = text.search(/\s/);
      const op = (sp === -1 ? text : text.slice(0, sp)).toLowerCase();
      const rest = sp === -1 ? '' : text.slice(sp + 1).trim();
      const args = tokenize(rest);

      if (op.startsWith('.')) {
        handleDirective(op, args, lineNo);
        return;
      }
      if (seg === 'data') fail(`Instruction "${op}" found in .data segment (add .text first)`);
      const size = expand(op, args, textPc, resolvePass1, false).length;
      stmts.push({ line: lineNo, raw: text, op, args, addr: textPc, size });
      textPc += size * 4;
    } catch (e) {
      if (e instanceof AsmError) errors.push({ line: lineNo, message: e.message });
      else throw e;
    }
  });

  function handleDirective(op: string, args: string[], line: number) {
    const needData = () => {
      if (seg !== 'data') fail(`${op} is only allowed in the .data segment`);
    };
    switch (op) {
      case '.text':
        seg = 'text';
        return;
      case '.data':
      case '.rodata':
      case '.bss':
        seg = 'data';
        return;
      case '.section': {
        const s = (args[0] ?? '').toLowerCase();
        seg = s.startsWith('.text') ? 'text' : 'data';
        return;
      }
      case '.globl':
      case '.global':
      case '.type':
      case '.size':
      case '.file':
        return;
      case '.equ':
      case '.set': {
        argCount(op, args, 2);
        if (!SYMBOL_RE.test(args[0])) fail(`Invalid symbol name "${args[0]}"`);
        const v = evalExpr(args[1], resolvePass1);
        if (v === null) fail(`${op}: value must be defined before use`);
        symbols.set(args[0], v!);
        symbolLines.set(args[0], line);
        return;
      }
      case '.word':
      case '.half':
      case '.byte': {
        needData();
        const size = op === '.word' ? 4 : op === '.half' ? 2 : 1;
        if (args.length === 0) fail(`${op} needs at least one value`);
        if (size > 1) alignData(size);
        for (const a of args) {
          dataItems.push({ line, addr: dataPc, size, expr: a });
          emitData(new Array(size).fill(0));
        }
        return;
      }
      case '.string':
      case '.asciz':
      case '.ascii': {
        needData();
        if (args.length === 0) fail(`${op} needs a string`);
        for (const a of args) {
          const s = parseStringLiteral(a);
          const bytes = Array.from(new TextEncoder().encode(s));
          if (op !== '.ascii') bytes.push(0);
          emitData(bytes);
        }
        return;
      }
      case '.space':
      case '.zero': {
        needData();
        argCount(op, args, 1);
        const n = evalExpr(args[0], resolvePass1);
        if (n === null || n < 0) fail(`${op} needs a non-negative size`);
        emitData(new Array(n!).fill(0));
        return;
      }
      case '.align':
      case '.balign':
      case '.p2align': {
        argCount(op, args, 1, 2);
        const n = evalExpr(args[0], resolvePass1) ?? 0;
        if (seg === 'data') alignData(op === '.balign' ? Math.max(1, n) : 2 ** n);
        return;
      }
      default:
        fail(`Unknown directive "${op}"`);
    }
  }

  // ---------------- Pass 2 ----------------
  const resolveFinal: Resolver = (n) => symbols.get(n) ?? null;
  const text: TextEntry[] = [];

  for (const st of stmts) {
    try {
      const basics = expand(st.op, st.args, st.addr, resolveFinal, true, st.size);
      if (basics.length !== st.size) fail('Internal error: expansion size changed between passes');
      basics.forEach((b, i) => {
        const pc = st.addr + i * 4;
        const spec = SPEC_BY_NAME.get(b.name)!;
        const word = encode(spec, b);
        const dec = decode(word)!;
        text.push({ addr: pc, word, line: st.line, source: i === 0 ? st.raw : '', basic: disassemble(dec) });
      });
    } catch (e) {
      if (e instanceof AsmError) errors.push({ line: st.line, message: e.message });
      else throw e;
    }
  }

  const data = new Uint8Array(dataBytes);
  for (const item of dataItems) {
    try {
      const v = evalExpr(item.expr, resolveFinal);
      if (v === null) fail(`Undefined symbol "${item.expr}"`);
      const off = item.addr - DATA_BASE;
      const lim = 2 ** (item.size * 8);
      if (v! >= lim || v! < -(lim / 2))
        warnings.push({ line: item.line, message: `Value ${item.expr} truncated to ${item.size * 8} bits` });
      for (let b = 0; b < item.size; b++) data[off + b] = (v! >>> (8 * b)) & 0xff;
    } catch (e) {
      if (e instanceof AsmError) errors.push({ line: item.line, message: e.message });
      else throw e;
    }
  }

  if (errors.length) {
    errors.sort((a, b) => a.line - b.line);
    return { ok: false, errors, warnings };
  }
  if (text.length === 0) warnings.push({ line: 1, message: 'Program contains no instructions' });

  const addrToIndex = new Map<number, number>();
  const lineToAddrs = new Map<number, number[]>();
  text.forEach((t, i) => {
    addrToIndex.set(t.addr, i);
    const arr = lineToAddrs.get(t.line) ?? [];
    arr.push(t.addr);
    lineToAddrs.set(t.line, arr);
  });

  const main = symbols.get('main');
  const entry = main !== undefined && addrToIndex.has(main) ? main : TEXT_BASE;

  return {
    ok: true,
    warnings,
    program: { text, textBase: TEXT_BASE, textEnd: textPc, data, dataBase: DATA_BASE, symbols, entry, addrToIndex, lineToAddrs },
  };
}
