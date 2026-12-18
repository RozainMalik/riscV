/**
 * Encode / decode RV32IM instructions to and from 32-bit machine words, plus a
 * disassembler and the bit-field layout used by the encoding visualizer.
 */
import { ABI_NAMES, INSTRUCTIONS, type InstrSpec } from './isa';

export interface Operands {
  rd?: number;
  rs1?: number;
  rs2?: number;
  imm?: number;
}

export interface Decoded {
  spec: InstrSpec;
  word: number;
  rd: number;
  rs1: number;
  rs2: number;
  /** Sign-extended immediate. For U-type this is the raw 20-bit field. */
  imm: number;
}

export function encode(spec: InstrSpec, o: Operands): number {
  const rd = o.rd ?? 0;
  const rs1 = o.rs1 ?? 0;
  const rs2 = o.rs2 ?? 0;
  const imm = o.imm ?? 0;
  const op = spec.opcode;
  const f3 = spec.funct3 ?? 0;
  const f7 = spec.funct7 ?? 0;

  if (spec.name === 'ecall') return 0x00000073;
  if (spec.name === 'ebreak') return 0x00100073;
  if (spec.name === 'fence') return 0x0ff0000f;

  let w: number;
  switch (spec.fmt) {
    case 'R':
      w = (f7 << 25) | (rs2 << 20) | (rs1 << 15) | (f3 << 12) | (rd << 7) | op;
      break;
    case 'I': {
      const immField = spec.kind === 'shiftImm' ? (f7 << 5) | (imm & 0x1f) : imm & 0xfff;
      w = (immField << 20) | (rs1 << 15) | (f3 << 12) | (rd << 7) | op;
      break;
    }
    case 'S':
      w = (((imm >> 5) & 0x7f) << 25) | (rs2 << 20) | (rs1 << 15) | (f3 << 12) | ((imm & 0x1f) << 7) | op;
      break;
    case 'B':
      w =
        (((imm >> 12) & 1) << 31) |
        (((imm >> 5) & 0x3f) << 25) |
        (rs2 << 20) |
        (rs1 << 15) |
        (f3 << 12) |
        (((imm >> 1) & 0xf) << 8) |
        (((imm >> 11) & 1) << 7) |
        op;
      break;
    case 'U':
      w = ((imm & 0xfffff) << 12) | (rd << 7) | op;
      break;
    case 'J':
      w =
        (((imm >> 20) & 1) << 31) |
        (((imm >> 1) & 0x3ff) << 21) |
        (((imm >> 11) & 1) << 20) |
        (((imm >> 12) & 0xff) << 12) |
        (rd << 7) |
        op;
      break;
  }
  return w >>> 0;
}

// Decoder lookup: opcode -> funct3 -> funct7 -> spec
const decodeTable = new Map<string, InstrSpec>();
for (const s of INSTRUCTIONS) {
  if (s.kind === 'system' || s.kind === 'fence') continue;
  const usesF7 = s.fmt === 'R' || s.kind === 'shiftImm';
  const usesF3 = s.fmt !== 'U' && s.fmt !== 'J';
  decodeTable.set(`${s.opcode}:${usesF3 ? s.funct3 : '-'}:${usesF7 ? s.funct7 : '-'}`, s);
}
const byName = (n: string) => INSTRUCTIONS.find((s) => s.name === n)!;
const ECALL = byName('ecall');
const EBREAK = byName('ebreak');
const FENCE = byName('fence');

export function decode(wordIn: number): Decoded | null {
  const word = wordIn >>> 0;
  const w = word | 0;
  const opcode = word & 0x7f;
  const rd = (word >>> 7) & 0x1f;
  const f3 = (word >>> 12) & 0x7;
  const rs1 = (word >>> 15) & 0x1f;
  const rs2 = (word >>> 20) & 0x1f;
  const f7 = (word >>> 25) & 0x7f;

  if (opcode === 0x73) {
    if (word === 0x00000073) return { spec: ECALL, word, rd: 0, rs1: 0, rs2: 0, imm: 0 };
    if (word === 0x00100073) return { spec: EBREAK, word, rd: 0, rs1: 0, rs2: 0, imm: 1 };
    return null;
  }
  if (opcode === 0x0f) return { spec: FENCE, word, rd: 0, rs1: 0, rs2: 0, imm: 0 };

  let spec: InstrSpec | undefined;
  switch (opcode) {
    case 0x33:
      spec = decodeTable.get(`${opcode}:${f3}:${f7}`);
      break;
    case 0x13:
      spec = f3 === 1 || f3 === 5 ? decodeTable.get(`${opcode}:${f3}:${f7}`) : decodeTable.get(`${opcode}:${f3}:-`);
      break;
    case 0x37:
    case 0x17:
    case 0x6f:
      spec = decodeTable.get(`${opcode}:-:-`);
      break;
    default:
      spec = decodeTable.get(`${opcode}:${f3}:-`);
  }
  if (!spec) return null;

  let imm = 0;
  switch (spec.fmt) {
    case 'I':
      imm = spec.kind === 'shiftImm' ? rs2 : w >> 20;
      break;
    case 'S':
      imm = ((w >> 25) << 5) | ((word >>> 7) & 0x1f);
      break;
    case 'B':
      imm = ((w >> 31) << 12) | (((word >>> 7) & 1) << 11) | (((word >>> 25) & 0x3f) << 5) | (((word >>> 8) & 0xf) << 1);
      break;
    case 'U':
      imm = word >>> 12;
      break;
    case 'J':
      imm = ((w >> 31) << 20) | (((word >>> 12) & 0xff) << 12) | (((word >>> 20) & 1) << 11) | (((word >>> 21) & 0x3ff) << 1);
      break;
  }
  return { spec, word, rd, rs1, rs2, imm };
}

export function regName(r: number, abi: boolean): string {
  return abi ? ABI_NAMES[r] : `x${r}`;
}

export const hex32 = (v: number) => '0x' + (v >>> 0).toString(16).padStart(8, '0');

/** Render a decoded instruction in canonical assembly syntax. */
export function disassemble(d: Decoded, abi = false): string {
  const R = (n: number) => regName(n, abi);
  const { spec, rd, rs1, rs2, imm } = d;
  switch (spec.kind) {
    case 'alu':
    case 'mul':
      return `${spec.name} ${R(rd)}, ${R(rs1)}, ${R(rs2)}`;
    case 'aluImm':
    case 'shiftImm':
      return `${spec.name} ${R(rd)}, ${R(rs1)}, ${imm}`;
    case 'load':
    case 'jalr':
      return `${spec.name} ${R(rd)}, ${imm}(${R(rs1)})`;
    case 'store':
      return `${spec.name} ${R(rs2)}, ${imm}(${R(rs1)})`;
    case 'branch':
      return `${spec.name} ${R(rs1)}, ${R(rs2)}, ${imm}`;
    case 'jal':
      return `${spec.name} ${R(rd)}, ${imm}`;
    case 'lui':
    case 'auipc':
      return `${spec.name} ${R(rd)}, 0x${imm.toString(16)}`;
    default:
      return spec.name;
  }
}

export interface BitField {
  label: string;
  /** Field role, used for colouring. */
  role: 'opcode' | 'rd' | 'funct3' | 'rs1' | 'rs2' | 'funct7' | 'imm';
  hi: number;
  lo: number;
  /** Human-readable value of the field. */
  value: string;
}

/** Split a machine word into the bit fields of its format, MSB first. */
export function bitFields(d: Decoded, abi = false): BitField[] {
  const w = d.word;
  const bits = (hi: number, lo: number) => (w >>> lo) & ((1 << (hi - lo + 1)) - 1);
  const bin = (hi: number, lo: number) => bits(hi, lo).toString(2).padStart(hi - lo + 1, '0');
  const reg = (n: number) => `${regName(n, false)}${abi ? ` (${ABI_NAMES[n]})` : ''}`;
  const opcode: BitField = { label: 'opcode', role: 'opcode', hi: 6, lo: 0, value: bin(6, 0) };
  const rd: BitField = { label: 'rd', role: 'rd', hi: 11, lo: 7, value: reg(d.rd) };
  const f3: BitField = { label: 'funct3', role: 'funct3', hi: 14, lo: 12, value: bin(14, 12) };
  const rs1: BitField = { label: 'rs1', role: 'rs1', hi: 19, lo: 15, value: reg(d.rs1) };
  const rs2: BitField = { label: 'rs2', role: 'rs2', hi: 24, lo: 20, value: reg(d.rs2) };

  switch (d.spec.fmt) {
    case 'R':
      return [{ label: 'funct7', role: 'funct7', hi: 31, lo: 25, value: bin(31, 25) }, rs2, rs1, f3, rd, opcode];
    case 'I':
      if (d.spec.kind === 'shiftImm')
        return [
          { label: 'funct7', role: 'funct7', hi: 31, lo: 25, value: bin(31, 25) },
          { label: 'shamt', role: 'imm', hi: 24, lo: 20, value: String(d.imm) },
          rs1, f3, rd, opcode,
        ];
      return [{ label: 'imm[11:0]', role: 'imm', hi: 31, lo: 20, value: String(d.imm) }, rs1, f3, rd, opcode];
    case 'S':
      return [
        { label: 'imm[11:5]', role: 'imm', hi: 31, lo: 25, value: bin(31, 25) },
        rs2, rs1, f3,
        { label: 'imm[4:0]', role: 'imm', hi: 11, lo: 7, value: bin(11, 7) },
        opcode,
      ];
    case 'B':
      return [
        { label: 'imm[12|10:5]', role: 'imm', hi: 31, lo: 25, value: bin(31, 25) },
        rs2, rs1, f3,
        { label: 'imm[4:1|11]', role: 'imm', hi: 11, lo: 7, value: bin(11, 7) },
        opcode,
      ];
    case 'U':
      return [{ label: 'imm[31:12]', role: 'imm', hi: 31, lo: 12, value: '0x' + d.imm.toString(16) }, rd, opcode];
    case 'J':
      return [{ label: 'imm[20|10:1|11|19:12]', role: 'imm', hi: 31, lo: 12, value: String(d.imm) }, rd, opcode];
  }
}
