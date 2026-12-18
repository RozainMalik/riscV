/**
 * The RV32IM CPU. Instructions are fetched as 32-bit words from simulated
 * memory, decoded and executed — so self-modifying code behaves like on real
 * hardware. Every step records an undo delta, enabling "step back".
 */
import type { Program } from './assembler';
import { decode, disassemble, hex32, type Decoded } from './encoding';
import { GP_INIT, SP_INIT } from './isa';
import { Memory } from './memory';
import { PipelineModel } from './pipeline';

export type RunState = 'ready' | 'paused' | 'halted' | 'error' | 'input';

export interface StepEvent {
  pc: number;
  decoded: Decoded;
  nextPc: number;
  regWrite?: { reg: number; value: number };
  memWrite?: { addr: number; size: number };
  memRead?: { addr: number; size: number };
  branchTaken?: boolean;
}

export type StepResult =
  | { kind: 'ok'; event: StepEvent }
  | { kind: 'halted'; event?: StepEvent; message: string }
  | { kind: 'break'; event: StepEvent }
  | { kind: 'input' }
  | { kind: 'error'; message: string };

interface Undo {
  pc: number;
  reg?: [number, number];
  mem?: [number, number][]; // addr, old byte
  outputLen: number;
  stdinConsumed: string;
  halted: boolean;
  exitCode: number | null;
  event: StepEvent | null;
  /** Marker for "ran off the end of .text": undoing only clears the halted flag. */
  haltOnly?: boolean;
}

const MAX_HISTORY = 200_000;

export class Machine {
  readonly regs = new Int32Array(32);
  pc = 0;
  readonly mem = new Memory();
  readonly pipeline: PipelineModel;
  output = '';
  /** Pending, not-yet-consumed console input. */
  stdin = '';
  halted = false;
  exitCode: number | null = null;
  instret = 0;
  lastEvent: StepEvent | null = null;
  private history: Undo[] = [];
  private cur: Undo | null = null;

  constructor(readonly program: Program) {
    this.pipeline = new PipelineModel((pc) => {
      const d = decode(this.mem.readWord(pc));
      return d ? disassemble(d, true) : '???';
    });
    this.reset();
  }

  reset(): void {
    this.regs.fill(0);
    this.regs[2] = SP_INIT;
    this.regs[3] = GP_INIT;
    this.mem.clear();
    for (const t of this.program.text) this.mem.write(t.addr, 4, t.word);
    this.mem.load(this.program.dataBase, this.program.data);
    this.pc = this.program.entry;
    this.output = '';
    this.stdin = '';
    this.halted = false;
    this.exitCode = null;
    this.instret = 0;
    this.lastEvent = null;
    this.history = [];
    this.pipeline.clear();
  }

  get canUndo(): boolean {
    return this.history.length > 0;
  }

  provideInput(text: string): void {
    this.stdin += text.endsWith('\n') ? text : text + '\n';
  }

  // --- state mutation with undo recording -------------------------------
  private setReg(r: number, v: number) {
    if (r === 0) return; // x0 is hard-wired to zero
    this.cur!.reg = [r, this.regs[r]];
    this.regs[r] = v | 0;
  }

  private store(addr: number, size: 1 | 2 | 4, v: number) {
    const mem = (this.cur!.mem ??= []);
    for (let i = 0; i < size; i++) mem.push([(addr + i) >>> 0, this.mem.readByte(addr + i)]);
    this.mem.write(addr, size, v);
  }

  private readLine(): string | null {
    const nl = this.stdin.indexOf('\n');
    if (nl === -1) return null;
    const line = this.stdin.slice(0, nl);
    this.cur!.stdinConsumed = this.stdin.slice(0, nl + 1);
    this.stdin = this.stdin.slice(nl + 1);
    return line;
  }

  private readCString(addr: number, max = 1 << 16): string {
    const bytes: number[] = [];
    for (let i = 0; i < max; i++) {
      const b = this.mem.readByte(addr + i);
      if (b === 0) break;
      bytes.push(b);
    }
    return new TextDecoder().decode(new Uint8Array(bytes));
  }

  // --- execution --------------------------------------------------------
  step(): StepResult {
    if (this.halted) return { kind: 'halted', message: 'Program has finished. Reset to run again.' };
    const pc = this.pc;
    if (pc === this.program.textEnd) {
      this.halted = true;
      this.exitCode = 0;
      this.pushHistoryForHalt(pc);
      return { kind: 'halted', message: 'Program finished (reached the end of .text)' };
    }
    if (pc % 4 !== 0) return { kind: 'error', message: `Instruction address misaligned: pc = ${hex32(pc)}` };

    const word = this.mem.readWord(pc);
    const d = decode(word);
    if (!d) return { kind: 'error', message: `Illegal instruction ${hex32(word)} at pc = ${hex32(pc)}` };

    this.cur = { pc, outputLen: this.output.length, stdinConsumed: '', halted: false, exitCode: null, event: this.lastEvent };
    const ev: StepEvent = { pc, decoded: d, nextPc: (pc + 4) >>> 0 };
    const regs = this.regs;
    const a = regs[d.rs1];
    const b = regs[d.rs2];
    const name = d.spec.name;
    let result: StepResult | null = null;

    switch (d.spec.kind) {
      case 'alu': {
        let v = 0;
        switch (name) {
          case 'add': v = a + b; break;
          case 'sub': v = a - b; break;
          case 'sll': v = a << (b & 31); break;
          case 'slt': v = a < b ? 1 : 0; break;
          case 'sltu': v = a >>> 0 < b >>> 0 ? 1 : 0; break;
          case 'xor': v = a ^ b; break;
          case 'srl': v = a >>> (b & 31); break;
          case 'sra': v = a >> (b & 31); break;
          case 'or': v = a | b; break;
          case 'and': v = a & b; break;
        }
        this.writeRd(ev, d.rd, v);
        break;
      }
      case 'mul':
        this.writeRd(ev, d.rd, mulDiv(name, a, b));
        break;
      case 'aluImm':
      case 'shiftImm': {
        const imm = d.imm;
        let v = 0;
        switch (name) {
          case 'addi': v = a + imm; break;
          case 'slti': v = a < imm ? 1 : 0; break;
          case 'sltiu': v = a >>> 0 < imm >>> 0 ? 1 : 0; break;
          case 'xori': v = a ^ imm; break;
          case 'ori': v = a | imm; break;
          case 'andi': v = a & imm; break;
          case 'slli': v = a << imm; break;
          case 'srli': v = a >>> imm; break;
          case 'srai': v = a >> imm; break;
        }
        this.writeRd(ev, d.rd, v);
        break;
      }
      case 'load': {
        const addr = (a + d.imm) >>> 0;
        const size = name === 'lw' ? 4 : name === 'lh' || name === 'lhu' ? 2 : 1;
        let v = this.mem.read(addr, size);
        if (name === 'lb') v = (v << 24) >> 24;
        else if (name === 'lh') v = (v << 16) >> 16;
        ev.memRead = { addr, size };
        this.writeRd(ev, d.rd, v);
        break;
      }
      case 'store': {
        const addr = (a + d.imm) >>> 0;
        const size = name === 'sw' ? 4 : name === 'sh' ? 2 : 1;
        this.store(addr, size, b);
        ev.memWrite = { addr, size };
        break;
      }
      case 'branch': {
        let take = false;
        switch (name) {
          case 'beq': take = a === b; break;
          case 'bne': take = a !== b; break;
          case 'blt': take = a < b; break;
          case 'bge': take = a >= b; break;
          case 'bltu': take = a >>> 0 < b >>> 0; break;
          case 'bgeu': take = a >>> 0 >= b >>> 0; break;
        }
        ev.branchTaken = take;
        if (take) ev.nextPc = (pc + d.imm) >>> 0;
        break;
      }
      case 'jal':
        this.writeRd(ev, d.rd, pc + 4);
        ev.nextPc = (pc + d.imm) >>> 0;
        break;
      case 'jalr': {
        const target = ((a + d.imm) & ~1) >>> 0;
        this.writeRd(ev, d.rd, pc + 4);
        ev.nextPc = target;
        break;
      }
      case 'lui':
        this.writeRd(ev, d.rd, d.imm << 12);
        break;
      case 'auipc':
        this.writeRd(ev, d.rd, pc + (d.imm << 12));
        break;
      case 'fence':
        break;
      case 'system':
        if (name === 'ebreak') result = { kind: 'break', event: ev };
        else {
          const r = this.syscall(ev);
          if (r === 'input') {
            this.cur = null;
            return { kind: 'input' };
          }
          if (typeof r === 'object') {
            this.cur = null;
            return r;
          }
          if (r === 'exit') result = { kind: 'halted', event: ev, message: `Program exited with code ${this.exitCode}` };
        }
        break;
    }

    this.pc = ev.nextPc;
    this.instret++;
    this.lastEvent = ev;
    this.history.push(this.cur);
    this.cur = null;
    if (this.history.length > MAX_HISTORY * 1.1) this.history.splice(0, this.history.length - MAX_HISTORY);
    this.pipeline.push({ pc, decoded: d, nextPc: ev.nextPc });
    if (this.pipeline.rows.length > MAX_HISTORY * 1.1) this.pipeline.trim(MAX_HISTORY);

    return result ?? { kind: 'ok', event: ev };
  }

  private pushHistoryForHalt(pc: number) {
    this.history.push({ pc, outputLen: this.output.length, stdinConsumed: '', halted: false, exitCode: null, event: this.lastEvent, haltOnly: true });
  }

  private writeRd(ev: StepEvent, rd: number, v: number) {
    if (rd === 0) return;
    this.setReg(rd, v);
    ev.regWrite = { reg: rd, value: this.regs[rd] };
  }

  /** Returns 'input' when blocked on console input, 'exit' on exit, an error result, or void. */
  private syscall(ev: StepEvent): 'input' | 'exit' | StepResult | void {
    const r = this.regs;
    const a0 = r[10];
    switch (r[17]) {
      case 1: this.output += String(a0); break;
      case 4: this.output += this.readCString(a0 >>> 0); break;
      case 11: this.output += String.fromCharCode(a0 & 0xff); break;
      case 34: this.output += hex32(a0); break;
      case 35: this.output += (a0 >>> 0).toString(2).padStart(32, '0'); break;
      case 36: this.output += String(a0 >>> 0); break;
      case 5: {
        const line = this.readLine();
        if (line === null) return 'input';
        const n = Number.parseInt(line.trim(), line.trim().toLowerCase().startsWith('0x') ? 16 : 10);
        if (Number.isNaN(n)) {
          this.stdin = this.cur!.stdinConsumed + this.stdin; // put it back
          return { kind: 'error', message: `ReadInt: "${line}" is not an integer` };
        }
        this.output += line + '\n'; // echo, like a terminal
        this.writeRd(ev, 10, n);
        break;
      }
      case 8: {
        const line = this.readLine();
        if (line === null) return 'input';
        this.output += line + '\n';
        const buf = a0 >>> 0;
        const max = r[11];
        if (max >= 1) {
          const bytes = new TextEncoder().encode(line + '\n').slice(0, max - 1);
          bytes.forEach((b, i) => this.store(buf + i, 1, b));
          this.store(buf + bytes.length, 1, 0);
          ev.memWrite = { addr: buf, size: bytes.length + 1 };
        }
        break;
      }
      case 12: {
        if (this.stdin.length === 0) return 'input';
        const ch = this.stdin[0];
        this.cur!.stdinConsumed = ch;
        this.stdin = this.stdin.slice(1);
        this.writeRd(ev, 10, ch.charCodeAt(0));
        break;
      }
      case 10:
        this.halted = true;
        this.exitCode = 0;
        return 'exit';
      case 93:
      case 17:
        this.halted = true;
        this.exitCode = a0;
        return 'exit';
      default:
        return { kind: 'error', message: `Unknown syscall a7 = ${r[17]} at pc = ${hex32(ev.pc)}` };
    }
  }

  /** Revert the most recent step. Returns false if there is nothing to undo. */
  undo(): boolean {
    const u = this.history.pop();
    if (!u) return false;
    if (u.haltOnly) {
      this.halted = false;
      this.exitCode = null;
      return true;
    }
    if (u.mem) for (let i = u.mem.length - 1; i >= 0; i--) this.mem.writeByte(u.mem[i][0], u.mem[i][1]);
    if (u.reg) this.regs[u.reg[0]] = u.reg[1];
    this.pc = u.pc;
    this.output = this.output.slice(0, u.outputLen);
    this.stdin = u.stdinConsumed + this.stdin;
    this.halted = u.halted;
    this.exitCode = u.exitCode;
    this.lastEvent = u.event;
    this.instret--;
    this.pipeline.pop();
    return true;
  }
}

function mulDiv(name: string, a: number, b: number): number {
  switch (name) {
    case 'mul':
      return Math.imul(a, b);
    case 'mulh':
      return Number(BigInt.asIntN(32, (BigInt(a) * BigInt(b)) >> 32n));
    case 'mulhsu':
      return Number(BigInt.asIntN(32, (BigInt(a) * BigInt(b >>> 0)) >> 32n));
    case 'mulhu':
      return Number(BigInt.asIntN(32, (BigInt(a >>> 0) * BigInt(b >>> 0)) >> 32n));
    case 'div':
      if (b === 0) return -1;
      if (a === -0x80000000 && b === -1) return a; // overflow
      return (a / b) | 0;
    case 'divu':
      if (b === 0) return -1;
      return Math.trunc((a >>> 0) / (b >>> 0)) | 0;
    case 'rem':
      if (b === 0) return a;
      if (a === -0x80000000 && b === -1) return 0;
      return a % b | 0;
    case 'remu':
      if (b === 0) return a;
      return (a >>> 0) % (b >>> 0) | 0;
  }
  return 0;
}
