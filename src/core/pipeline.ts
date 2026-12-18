/**
 * Trace-driven timing model of the classic 5-stage RISC-V pipeline
 * (IF → ID → EX → MEM → WB, as in Patterson & Hennessy).
 *
 * The functional simulator executes instructions one at a time; every retired
 * instruction is pushed here and assigned the cycle in which it enters each
 * stage. The model accounts for:
 *   - RAW data hazards, with or without forwarding (EX/MEM→EX, MEM/WB→EX)
 *   - load-use stalls (1 bubble when forwarding is on)
 *   - control hazards: static predict-not-taken, branches/jumps resolved in EX,
 *     so a taken branch flushes the two wrong-path instructions behind it
 *   - register file written in the first half of a cycle, read in the second.
 */
import { disassemble, type Decoded } from './encoding';

export type Stage = 'IF' | 'ID' | 'EX' | 'MEM' | 'WB';
export const STAGES: Stage[] = ['IF', 'ID', 'EX', 'MEM', 'WB'];

export interface TraceEntry {
  pc: number;
  decoded: Decoded;
  nextPc: number;
}

export interface Forward {
  reg: number;
  from: 'EX/MEM' | 'MEM/WB';
  producerPc: number;
}

export interface FlushedInstr {
  pc: number;
  text: string;
  /** Cycle the wrong-path instruction was fetched. */
  IF: number;
  /** Cycle it reached ID (or null if squashed while still in IF). */
  ID: number | null;
  /** Cycle in which it was squashed (last cycle it occupied a stage). */
  squashed: number;
}

export interface PipeRow {
  seq: number;
  pc: number;
  text: string;
  IF: number;
  ID: number;
  EX: number;
  MEM: number;
  WB: number;
  /** Bubbles inserted while this instruction waited in ID. */
  stalls: number;
  stallReason: string | null;
  forwards: Forward[];
  taken: boolean;
  flushed: FlushedInstr[];
  rd: number; // destination register (0 = none)
  isLoad: boolean;
  /** Running totals after this instruction, so pop() restores stats exactly. */
  totalStalls: number;
  totalFlushes: number;
}

export interface PipelineStats {
  instructions: number;
  cycles: number;
  stalls: number;
  flushes: number;
  cpi: number;
}

/** Fetches the instruction text at an address (for wrong-path instructions). */
export type Fetcher = (pc: number) => string;

function sources(d: Decoded): number[] {
  switch (d.spec.kind) {
    case 'alu':
    case 'mul':
    case 'branch':
    case 'store':
      return [d.rs1, d.rs2];
    case 'aluImm':
    case 'shiftImm':
    case 'load':
    case 'jalr':
      return [d.rs1];
    case 'system':
      return d.spec.name === 'ecall' ? [17, 10, 11] : [];
    default:
      return [];
  }
}

function dest(d: Decoded): number {
  switch (d.spec.kind) {
    case 'store':
    case 'branch':
    case 'fence':
      return 0;
    case 'system':
      return d.spec.name === 'ecall' ? 10 : 0;
    default:
      return d.rd;
  }
}

export class PipelineModel {
  rows: PipeRow[] = [];
  forwarding = true;
  private seq = 0;
  private trace: TraceEntry[] = [];

  constructor(private fetchText: Fetcher) {}

  clear(): void {
    this.rows = [];
    this.trace = [];
    this.seq = 0;
  }

  setForwarding(on: boolean): void {
    if (on === this.forwarding) return;
    this.forwarding = on;
    const trace = this.trace;
    this.clear();
    for (const t of trace) this.push(t);
  }

  push(t: TraceEntry): void {
    this.trace.push(t);
    const prev = this.rows[this.rows.length - 1];
    const d = t.decoded;

    let IF = prev ? Math.max(prev.IF + 1, prev.ID) : 1;
    if (prev?.taken) IF = Math.max(IF, prev.EX + 1);
    const ID = Math.max(IF + 1, prev ? prev.EX : 0);

    // Data hazards: find the most recent producer of each source register.
    let EX = Math.max(ID + 1, prev ? prev.MEM : 0);
    const baseEX = EX;
    let reason: string | null = null;
    const producers: { reg: number; p: PipeRow }[] = [];
    for (const src of new Set(sources(d))) {
      if (src === 0) continue;
      for (let k = this.rows.length - 1; k >= Math.max(0, this.rows.length - 8); k--) {
        const p = this.rows[k];
        if (p.rd === src) {
          producers.push({ reg: src, p });
          const ready = this.forwarding ? (p.isLoad ? p.MEM + 1 : p.EX + 1) : p.WB + 1;
          if (ready > EX) {
            EX = ready;
            reason = this.forwarding && p.isLoad ? `load-use on x${src}` : `RAW on x${src}`;
          }
          break;
        }
      }
    }
    if (EX === baseEX) reason = null;

    // Which operands arrive through a forwarding path (vs. the register file)?
    const forwards: Forward[] = [];
    if (this.forwarding) {
      for (const { reg, p } of producers) {
        if (p.WB <= EX - 1) continue; // already written back: read from register file in ID
        if (!p.isLoad && p.EX === EX - 1) forwards.push({ reg, from: 'EX/MEM', producerPc: p.pc });
        else if (p.MEM === EX - 1) forwards.push({ reg, from: 'MEM/WB', producerPc: p.pc });
      }
    }

    const MEM = Math.max(EX + 1, prev ? prev.WB : 0);
    const WB = MEM + 1;
    const taken = t.nextPc !== ((t.pc + 4) >>> 0);

    const flushed: FlushedInstr[] = [];
    if (taken) {
      // Wrong-path instructions fetched under predict-not-taken, squashed when EX resolves.
      flushed.push({ pc: t.pc + 4, text: this.fetchText(t.pc + 4), IF: ID, ID: EX, squashed: EX });
      flushed.push({ pc: t.pc + 8, text: this.fetchText(t.pc + 8), IF: EX, ID: null, squashed: EX });
    }

    const stalls = EX - ID - 1;
    this.rows.push({
      seq: this.seq++,
      pc: t.pc,
      text: disassemble(d, true),
      IF, ID, EX, MEM, WB,
      stalls,
      stallReason: stalls > 0 ? reason : null,
      forwards,
      taken,
      flushed,
      rd: dest(d),
      isLoad: d.spec.kind === 'load',
      totalStalls: (prev?.totalStalls ?? 0) + stalls,
      totalFlushes: (prev?.totalFlushes ?? 0) + flushed.length,
    });
  }

  pop(): void {
    this.trace.pop();
    this.rows.pop();
    this.seq = Math.max(0, this.seq - 1);
  }

  /** Drop the oldest rows (keeps memory bounded on long runs). */
  trim(keep: number): void {
    if (this.rows.length > keep) {
      this.rows.splice(0, this.rows.length - keep);
      this.trace.splice(0, this.trace.length - keep);
    }
  }

  get stats(): PipelineStats {
    const last = this.rows[this.rows.length - 1];
    const instructions = this.seq;
    const cycles = last ? last.WB : 0;
    return {
      instructions,
      cycles,
      stalls: last?.totalStalls ?? 0,
      flushes: last?.totalFlushes ?? 0,
      cpi: instructions ? cycles / instructions : 0,
    };
  }

  /** Index of the last row fetched at or before `cycle` (rows are in fetch order). */
  indexAtCycle(cycle: number): number {
    let lo = 0;
    let hi = this.rows.length - 1;
    let ans = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (this.rows[mid].IF <= cycle) {
        ans = mid;
        lo = mid + 1;
      } else hi = mid - 1;
    }
    return ans;
  }

  /** What occupies each stage at a given cycle. */
  snapshot(cycle: number): Record<Stage, StageSlot> {
    const res = Object.fromEntries(STAGES.map((s) => [s, { text: '', pc: null, kind: 'empty' }])) as Record<Stage, StageSlot>;
    const anchor = this.indexAtCycle(cycle);
    for (let i = Math.max(0, anchor - 16); i <= anchor; i++) {
      const r = this.rows[i];
      const stage = stageAt(r, cycle);
      if (stage) res[stage] = { text: r.text, pc: r.pc, kind: 'instr', row: r };
      // An instruction stalled in ID leaves a bubble in EX.
      if (stage === 'ID' && cycle > r.ID && res.EX.kind === 'empty') res.EX = { text: 'bubble', pc: null, kind: 'bubble' };
      for (const f of r.flushed) {
        if (cycle >= f.IF && cycle <= f.squashed) {
          const s: Stage = f.ID !== null && cycle >= f.ID ? 'ID' : 'IF';
          if (res[s].kind === 'empty') res[s] = { text: f.text, pc: f.pc, kind: 'flushed' };
        }
      }
    }
    // Gaps between occupied stages are bubbles (from stalls or squashed instructions).
    const filled = STAGES.map((s) => res[s].kind !== 'empty');
    STAGES.forEach((s, i) => {
      if (!filled[i] && filled.slice(0, i).some(Boolean) && filled.slice(i + 1).some(Boolean))
        res[s] = { text: 'bubble', pc: null, kind: 'bubble' };
    });
    return res;
  }
}

export interface StageSlot {
  text: string;
  pc: number | null;
  kind: 'instr' | 'bubble' | 'flushed' | 'empty';
  row?: PipeRow;
}

export function stageAt(r: PipeRow, c: number): Stage | null {
  if (c >= r.IF && c < r.ID) return 'IF';
  if (c >= r.ID && c < r.EX) return 'ID';
  if (c === r.EX) return 'EX';
  if (c === r.MEM) return 'MEM';
  if (c === r.WB) return 'WB';
  return null;
}
