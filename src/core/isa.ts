/**
 * RV32IM instruction-set definitions: formats, opcodes, register names and the
 * memory map used by the simulator (RARS-compatible addresses).
 */

export type Format = 'R' | 'I' | 'S' | 'B' | 'U' | 'J';

export type Kind =
  | 'alu' // register-register ALU (R)
  | 'mul' // M extension (R)
  | 'aluImm' // register-immediate ALU (I)
  | 'shiftImm' // shift by immediate (I, funct7 in imm[11:5])
  | 'load'
  | 'store'
  | 'branch'
  | 'jal'
  | 'jalr'
  | 'lui'
  | 'auipc'
  | 'system'
  | 'fence';

export interface InstrSpec {
  name: string;
  fmt: Format;
  kind: Kind;
  opcode: number;
  funct3?: number;
  funct7?: number;
  /** Operand syntax shown in the reference. */
  syntax: string;
  /** Short semantic description. */
  desc: string;
  ext: 'RV32I' | 'RV32M';
}

const OP = 0b0110011;
const OP_IMM = 0b0010011;
const LOAD = 0b0000011;
const STORE = 0b0100011;
const BRANCH = 0b1100011;
const JAL = 0b1101111;
const JALR = 0b1100111;
const LUI = 0b0110111;
const AUIPC = 0b0010111;
const SYSTEM = 0b1110011;
const MISC_MEM = 0b0001111;

const r = (name: string, funct3: number, funct7: number, desc: string, kind: Kind = 'alu'): InstrSpec => ({
  name, fmt: 'R', kind, opcode: OP, funct3, funct7, syntax: 'rd, rs1, rs2', desc,
  ext: kind === 'mul' ? 'RV32M' : 'RV32I',
});
const iAlu = (name: string, funct3: number, desc: string): InstrSpec => ({
  name, fmt: 'I', kind: 'aluImm', opcode: OP_IMM, funct3, syntax: 'rd, rs1, imm', desc, ext: 'RV32I',
});
const iShift = (name: string, funct3: number, funct7: number, desc: string): InstrSpec => ({
  name, fmt: 'I', kind: 'shiftImm', opcode: OP_IMM, funct3, funct7, syntax: 'rd, rs1, shamt', desc, ext: 'RV32I',
});
const load = (name: string, funct3: number, desc: string): InstrSpec => ({
  name, fmt: 'I', kind: 'load', opcode: LOAD, funct3, syntax: 'rd, imm(rs1)', desc, ext: 'RV32I',
});
const store = (name: string, funct3: number, desc: string): InstrSpec => ({
  name, fmt: 'S', kind: 'store', opcode: STORE, funct3, syntax: 'rs2, imm(rs1)', desc, ext: 'RV32I',
});
const branch = (name: string, funct3: number, desc: string): InstrSpec => ({
  name, fmt: 'B', kind: 'branch', opcode: BRANCH, funct3, syntax: 'rs1, rs2, label', desc, ext: 'RV32I',
});

export const INSTRUCTIONS: InstrSpec[] = [
  // RV32I register-register
  r('add', 0, 0x00, 'rd = rs1 + rs2'),
  r('sub', 0, 0x20, 'rd = rs1 - rs2'),
  r('sll', 1, 0x00, 'rd = rs1 << rs2[4:0]'),
  r('slt', 2, 0x00, 'rd = (rs1 < rs2) ? 1 : 0  (signed)'),
  r('sltu', 3, 0x00, 'rd = (rs1 < rs2) ? 1 : 0  (unsigned)'),
  r('xor', 4, 0x00, 'rd = rs1 ^ rs2'),
  r('srl', 5, 0x00, 'rd = rs1 >> rs2[4:0]  (logical)'),
  r('sra', 5, 0x20, 'rd = rs1 >> rs2[4:0]  (arithmetic)'),
  r('or', 6, 0x00, 'rd = rs1 | rs2'),
  r('and', 7, 0x00, 'rd = rs1 & rs2'),
  // RV32M
  r('mul', 0, 0x01, 'rd = (rs1 × rs2)[31:0]', 'mul'),
  r('mulh', 1, 0x01, 'rd = (rs1 × rs2)[63:32]  (signed × signed)', 'mul'),
  r('mulhsu', 2, 0x01, 'rd = (rs1 × rs2)[63:32]  (signed × unsigned)', 'mul'),
  r('mulhu', 3, 0x01, 'rd = (rs1 × rs2)[63:32]  (unsigned × unsigned)', 'mul'),
  r('div', 4, 0x01, 'rd = rs1 ÷ rs2  (signed, rounds toward zero)', 'mul'),
  r('divu', 5, 0x01, 'rd = rs1 ÷ rs2  (unsigned)', 'mul'),
  r('rem', 6, 0x01, 'rd = rs1 mod rs2  (signed)', 'mul'),
  r('remu', 7, 0x01, 'rd = rs1 mod rs2  (unsigned)', 'mul'),
  // register-immediate
  iAlu('addi', 0, 'rd = rs1 + imm'),
  iAlu('slti', 2, 'rd = (rs1 < imm) ? 1 : 0  (signed)'),
  iAlu('sltiu', 3, 'rd = (rs1 < imm) ? 1 : 0  (unsigned)'),
  iAlu('xori', 4, 'rd = rs1 ^ imm'),
  iAlu('ori', 6, 'rd = rs1 | imm'),
  iAlu('andi', 7, 'rd = rs1 & imm'),
  iShift('slli', 1, 0x00, 'rd = rs1 << shamt'),
  iShift('srli', 5, 0x00, 'rd = rs1 >> shamt  (logical)'),
  iShift('srai', 5, 0x20, 'rd = rs1 >> shamt  (arithmetic)'),
  // loads / stores
  load('lb', 0, 'rd = sext(M[rs1 + imm][7:0])'),
  load('lh', 1, 'rd = sext(M[rs1 + imm][15:0])'),
  load('lw', 2, 'rd = M[rs1 + imm][31:0]'),
  load('lbu', 4, 'rd = zext(M[rs1 + imm][7:0])'),
  load('lhu', 5, 'rd = zext(M[rs1 + imm][15:0])'),
  store('sb', 0, 'M[rs1 + imm][7:0] = rs2[7:0]'),
  store('sh', 1, 'M[rs1 + imm][15:0] = rs2[15:0]'),
  store('sw', 2, 'M[rs1 + imm][31:0] = rs2'),
  // branches
  branch('beq', 0, 'if (rs1 == rs2) pc += imm'),
  branch('bne', 1, 'if (rs1 != rs2) pc += imm'),
  branch('blt', 4, 'if (rs1 < rs2) pc += imm  (signed)'),
  branch('bge', 5, 'if (rs1 >= rs2) pc += imm  (signed)'),
  branch('bltu', 6, 'if (rs1 < rs2) pc += imm  (unsigned)'),
  branch('bgeu', 7, 'if (rs1 >= rs2) pc += imm  (unsigned)'),
  // jumps / upper immediates
  { name: 'jal', fmt: 'J', kind: 'jal', opcode: JAL, syntax: 'rd, label', desc: 'rd = pc + 4; pc += imm', ext: 'RV32I' },
  { name: 'jalr', fmt: 'I', kind: 'jalr', opcode: JALR, funct3: 0, syntax: 'rd, imm(rs1)', desc: 'rd = pc + 4; pc = (rs1 + imm) & ~1', ext: 'RV32I' },
  { name: 'lui', fmt: 'U', kind: 'lui', opcode: LUI, syntax: 'rd, imm20', desc: 'rd = imm20 << 12', ext: 'RV32I' },
  { name: 'auipc', fmt: 'U', kind: 'auipc', opcode: AUIPC, syntax: 'rd, imm20', desc: 'rd = pc + (imm20 << 12)', ext: 'RV32I' },
  // system
  { name: 'ecall', fmt: 'I', kind: 'system', opcode: SYSTEM, funct3: 0, syntax: '', desc: 'Environment call (syscall number in a7)', ext: 'RV32I' },
  { name: 'ebreak', fmt: 'I', kind: 'system', opcode: SYSTEM, funct3: 0, syntax: '', desc: 'Breakpoint: pauses the simulator', ext: 'RV32I' },
  { name: 'fence', fmt: 'I', kind: 'fence', opcode: MISC_MEM, funct3: 0, syntax: '', desc: 'Memory ordering fence (no-op in this simulator)', ext: 'RV32I' },
];

export const SPEC_BY_NAME = new Map(INSTRUCTIONS.map((s) => [s.name, s]));

export const ABI_NAMES = [
  'zero', 'ra', 'sp', 'gp', 'tp', 't0', 't1', 't2',
  's0', 's1', 'a0', 'a1', 'a2', 'a3', 'a4', 'a5',
  'a6', 'a7', 's2', 's3', 's4', 's5', 's6', 's7',
  's8', 's9', 's10', 's11', 't3', 't4', 't5', 't6',
];

export const REGISTER_ROLES = [
  'Hard-wired zero', 'Return address', 'Stack pointer', 'Global pointer', 'Thread pointer',
  'Temporary', 'Temporary', 'Temporary', 'Saved / frame pointer', 'Saved',
  'Argument / return value', 'Argument / return value', 'Argument', 'Argument', 'Argument', 'Argument',
  'Argument', 'Argument / syscall number', 'Saved', 'Saved', 'Saved', 'Saved', 'Saved', 'Saved',
  'Saved', 'Saved', 'Saved', 'Saved', 'Temporary', 'Temporary', 'Temporary', 'Temporary',
];

const REG_LOOKUP = new Map<string, number>();
ABI_NAMES.forEach((n, i) => REG_LOOKUP.set(n, i));
for (let i = 0; i < 32; i++) REG_LOOKUP.set(`x${i}`, i);
REG_LOOKUP.set('fp', 8);

export function parseRegister(tok: string): number | null {
  const v = REG_LOOKUP.get(tok.trim().toLowerCase());
  return v === undefined ? null : v;
}

export function isRegisterName(tok: string): boolean {
  return REG_LOOKUP.has(tok.trim().toLowerCase());
}

// Memory map (matches RARS so programs/tutorials transfer directly).
export const TEXT_BASE = 0x00400000;
export const DATA_BASE = 0x10010000;
export const GP_INIT = 0x10008000;
export const SP_INIT = 0x7fffeffc;

export const PSEUDO_INSTRUCTIONS: { syntax: string; expansion: string }[] = [
  { syntax: 'nop', expansion: 'addi x0, x0, 0' },
  { syntax: 'li rd, imm', expansion: 'addi rd, x0, imm  — or —  lui rd, hi; addi rd, rd, lo' },
  { syntax: 'la rd, label', expansion: 'auipc rd, hi; addi rd, rd, lo' },
  { syntax: 'mv rd, rs', expansion: 'addi rd, rs, 0' },
  { syntax: 'not rd, rs', expansion: 'xori rd, rs, -1' },
  { syntax: 'neg rd, rs', expansion: 'sub rd, x0, rs' },
  { syntax: 'seqz rd, rs', expansion: 'sltiu rd, rs, 1' },
  { syntax: 'snez rd, rs', expansion: 'sltu rd, x0, rs' },
  { syntax: 'sltz rd, rs', expansion: 'slt rd, rs, x0' },
  { syntax: 'sgtz rd, rs', expansion: 'slt rd, x0, rs' },
  { syntax: 'beqz rs, label', expansion: 'beq rs, x0, label' },
  { syntax: 'bnez rs, label', expansion: 'bne rs, x0, label' },
  { syntax: 'blez rs, label', expansion: 'bge x0, rs, label' },
  { syntax: 'bgez rs, label', expansion: 'bge rs, x0, label' },
  { syntax: 'bltz rs, label', expansion: 'blt rs, x0, label' },
  { syntax: 'bgtz rs, label', expansion: 'blt x0, rs, label' },
  { syntax: 'bgt rs, rt, label', expansion: 'blt rt, rs, label' },
  { syntax: 'ble rs, rt, label', expansion: 'bge rt, rs, label' },
  { syntax: 'bgtu rs, rt, label', expansion: 'bltu rt, rs, label' },
  { syntax: 'bleu rs, rt, label', expansion: 'bgeu rt, rs, label' },
  { syntax: 'j label', expansion: 'jal x0, label' },
  { syntax: 'jal label', expansion: 'jal ra, label' },
  { syntax: 'jr rs', expansion: 'jalr x0, 0(rs)' },
  { syntax: 'jalr rs', expansion: 'jalr ra, 0(rs)' },
  { syntax: 'ret', expansion: 'jalr x0, 0(ra)' },
  { syntax: 'call label', expansion: 'jal ra, label' },
  { syntax: 'tail label', expansion: 'jal x0, label' },
  { syntax: 'lw rd, label', expansion: 'auipc rd, hi; lw rd, lo(rd)  (also lb/lh/lbu/lhu)' },
  { syntax: 'sw rs, label, rt', expansion: 'auipc rt, hi; sw rs, lo(rt)  (also sb/sh)' },
];

export const DIRECTIVES: { name: string; desc: string }[] = [
  { name: '.text', desc: 'Switch to the code segment (0x00400000)' },
  { name: '.data', desc: 'Switch to the data segment (0x10010000)' },
  { name: '.word v, …', desc: '32-bit values (numbers or labels), auto-aligned to 4' },
  { name: '.half v, …', desc: '16-bit values, auto-aligned to 2' },
  { name: '.byte v, …', desc: '8-bit values' },
  { name: '.string "s"', desc: 'Null-terminated string (alias .asciz)' },
  { name: '.ascii "s"', desc: 'String without terminator' },
  { name: '.space n', desc: 'Reserve n zero bytes (alias .zero)' },
  { name: '.align n', desc: 'Align to 2ⁿ bytes (.balign n aligns to n bytes)' },
  { name: '.equ name, v', desc: 'Define a constant (alias .set)' },
  { name: '.globl sym', desc: 'Accepted and ignored (alias .global)' },
];

export const SYSCALLS: { a7: number; name: string; desc: string }[] = [
  { a7: 1, name: 'PrintInt', desc: 'Print a0 as a signed decimal' },
  { a7: 4, name: 'PrintString', desc: 'Print the null-terminated string at address a0' },
  { a7: 5, name: 'ReadInt', desc: 'Read a line of input as an integer into a0' },
  { a7: 8, name: 'ReadString', desc: 'Read a line into buffer a0 (max length a1)' },
  { a7: 10, name: 'Exit', desc: 'Stop the program (exit code 0)' },
  { a7: 11, name: 'PrintChar', desc: 'Print the low byte of a0 as a character' },
  { a7: 12, name: 'ReadChar', desc: 'Read one character into a0' },
  { a7: 34, name: 'PrintIntHex', desc: 'Print a0 as 0x-prefixed hexadecimal' },
  { a7: 35, name: 'PrintIntBinary', desc: 'Print a0 as 32 binary digits' },
  { a7: 36, name: 'PrintIntUnsigned', desc: 'Print a0 as an unsigned decimal' },
  { a7: 93, name: 'Exit2', desc: 'Stop the program with exit code a0' },
];
