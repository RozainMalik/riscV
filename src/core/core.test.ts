import { describe, expect, it } from 'vitest';
import { EXAMPLES } from '../examples';
import { assemble, type Program } from './assembler';
import { decode, disassemble, encode } from './encoding';
import { INSTRUCTIONS, SPEC_BY_NAME, TEXT_BASE } from './isa';
import { Machine } from './machine';

function asm(src: string): Program {
  const r = assemble(src);
  if (!r.ok) throw new Error(r.errors.map((e) => `${e.line}: ${e.message}`).join('\n'));
  return r.program;
}

function words(src: string): number[] {
  return asm(src).text.map((t) => t.word);
}

function run(src: string, input = '', maxSteps = 1_000_000): Machine {
  const m = new Machine(asm(src));
  if (input) m.provideInput(input.replace(/\n$/, ''));
  for (let i = 0; i < maxSteps; i++) {
    const r = m.step();
    if (r.kind === 'halted') return m;
    if (r.kind === 'error') throw new Error(r.message);
    if (r.kind === 'input') throw new Error('unexpected input request');
  }
  throw new Error('step limit');
}

describe('encoding (reference values from the RISC-V spec / GNU as)', () => {
  const cases: [string, number][] = [
    ['addi x1, x0, 5', 0x00500093],
    ['add x3, x1, x2', 0x002081b3],
    ['sub x3, x1, x2', 0x402081b3],
    ['lw x6, 0(x3)', 0x0001a303],
    ['sw x3, 0(x2)', 0x00312023],
    ['beq x1, x2, 8', 0x00208463],
    ['jal x1, 8', 0x008000ef],
    ['lui x5, 1', 0x000012b7],
    ['srai x5, x6, 3', 0x40335293],
    ['mul x3, x1, x2', 0x022081b3],
    ['ecall', 0x00000073],
    ['ebreak', 0x00100073],
    ['ret', 0x00008067],
    ['addi a0, zero, 42', 0x02a00513],
    ['sb a0, -1(sp)', 0xfea10fa3],
  ];
  for (const [src, word] of cases) {
    it(src, () => expect(words(src)[0]).toBe(word));
  }

  it('encodes backward branches', () => {
    expect(words('loop: addi x1, x1, 1\n bne x1, x2, loop')[1]).toBe(0xfe209ee3);
  });

  it('round-trips every instruction through decode', () => {
    for (const spec of INSTRUCTIONS) {
      const ops = { rd: 5, rs1: 6, rs2: 7, imm: spec.kind === 'shiftImm' ? 13 : spec.fmt === 'U' ? 0xabcde : spec.fmt === 'B' || spec.fmt === 'J' ? -16 : -5 };
      const d = decode(encode(spec, ops));
      expect(d?.spec.name, spec.name).toBe(spec.name);
      if (spec.kind === 'system' || spec.kind === 'fence') continue;
      if (spec.fmt !== 'S' && spec.fmt !== 'B') expect(d!.rd).toBe(5);
      if (spec.fmt !== 'U' && spec.fmt !== 'J') expect(d!.rs1).toBe(6);
      if (spec.fmt !== 'I' && spec.fmt !== 'U' && spec.fmt !== 'J') expect(d!.imm === ops.imm || spec.fmt === 'R').toBe(true);
    }
  });

  it('rejects illegal words', () => {
    expect(decode(0)).toBeNull();
    expect(decode(0xffffffff)).toBeNull();
  });

  it('disassembles', () => {
    const d = decode(encode(SPEC_BY_NAME.get('lw')!, { rd: 10, rs1: 2, imm: -8 }))!;
    expect(disassemble(d, true)).toBe('lw a0, -8(sp)');
  });
});

describe('assembler', () => {
  it('expands li to one or two instructions', () => {
    expect(words('li t0, 100')).toHaveLength(1);
    expect(words('li t0, 0x12345678')).toHaveLength(2);
    expect(words('li t0, -2048')).toHaveLength(1);
    expect(words('li t0, 2048')).toHaveLength(2);
  });

  it('resolves labels forward and backward', () => {
    const p = asm('j end\nnop\nend: j end');
    expect(p.symbols.get('end')).toBe(TEXT_BASE + 8);
    expect(decode(p.text[0].word)!.imm).toBe(8);
    expect(decode(p.text[2].word)!.imm).toBe(0);
  });

  it('accepts the legacy comma-less syntax', () => {
    expect(words('add x5 x6 x7\nlw x6 0(x3)\nli x3 20')).toEqual(words('add x5, x6, x7\nlw x6, 0(x3)\nli x3, 20'));
  });

  it('lays out data with alignment', () => {
    const p = asm('.data\nb: .byte 1\nw: .word 0x11223344\ns: .string "hi"\n.text\nnop');
    expect(p.symbols.get('w')! % 4).toBe(0);
    expect(Array.from(p.data.slice(4, 8))).toEqual([0x44, 0x33, 0x22, 0x11]);
    expect(Array.from(p.data.slice(8, 11))).toEqual([104, 105, 0]);
  });

  it('reports errors with line numbers', () => {
    const r = assemble('nop\naddi x1, x2\nfoo x1\nbeq x1, x2, nowhere\naddi x1, x1, 5000');
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.map((e) => e.line)).toEqual([2, 3, 4, 5]);
  });

  it('rejects duplicate labels and unknown registers', () => {
    expect(assemble('a: nop\na: nop').ok).toBe(false);
    expect(assemble('add x1, x2, x32').ok).toBe(false);
  });

  it('starts at main when defined', () => {
    expect(asm('foo: nop\nmain: nop').entry).toBe(TEXT_BASE + 4);
  });
});

describe('execution', () => {
  it('keeps x0 hard-wired to zero', () => {
    const m = run('addi x0, x0, 5\naddi x1, x0, 1');
    expect(m.regs[0]).toBe(0);
    expect(m.regs[1]).toBe(1);
  });

  it('handles 32-bit wrap-around and shifts', () => {
    const m = run('li t0, 0x7fffffff\naddi t1, t0, 1\nli t2, -8\nsrai t3, t2, 1\nsrli t4, t2, 28\nsll t5, t2, t2');
    expect(m.regs[6]).toBe(-0x80000000);
    expect(m.regs[28]).toBe(-4);
    expect(m.regs[29]).toBe(15);
    expect(m.regs[30]).toBe(-8 << 24);
  });

  it('implements M-extension edge cases', () => {
    const m = run(`
      li t0, -7
      li t1, 2
      div  a0, t0, t1
      rem  a1, t0, t1
      div  a2, t0, zero
      rem  a3, t0, zero
      li   t2, 0x80000000
      li   t3, -1
      div  a4, t2, t3
      mulh a5, t2, t2
      mulhu a6, t3, t3
      divu s2, t3, t1
    `);
    expect([m.regs[10], m.regs[11], m.regs[12], m.regs[13], m.regs[14]]).toEqual([-3, -1, -1, -7, -0x80000000]);
    expect(m.regs[15]).toBe(0x40000000);
    expect(m.regs[16]).toBe(-2);
    expect(m.regs[18]).toBe(0x7fffffff);
  });

  it('loads and stores with sign/zero extension', () => {
    const m = run(`
      .data
      buf: .word 0
      .text
      la t0, buf
      li t1, -2
      sh t1, 0(t0)
      lh a0, 0(t0)
      lhu a1, 0(t0)
      lb a2, 1(t0)
      lbu a3, 1(t0)
    `);
    expect([m.regs[10], m.regs[11], m.regs[12], m.regs[13]]).toEqual([-2, 0xfffe, -1, 0xff]);
  });

  it('steps back exactly', () => {
    const m = new Machine(asm('li t0, 5\nli t1, 7\nadd t2, t0, t1\naddi sp, sp, -4\nsw t2, 0(sp)'));
    for (let i = 0; i < 5; i++) m.step();
    const sp = m.regs[2] >>> 0;
    expect(m.mem.readWord(sp)).toBe(12);
    m.undo();
    expect(m.mem.readWord(sp)).toBe(0);
    m.undo();
    m.undo();
    expect(m.regs[7]).toBe(0);
    expect(m.pc).toBe(TEXT_BASE + 8);
    expect(m.pipeline.rows).toHaveLength(2);
  });

  for (const ex of EXAMPLES) {
    it(`example: ${ex.title}`, () => {
      const m = run(ex.source, ex.input);
      expect(m.output).toBe(ex.expect);
    });
  }
});

describe('pipeline model', () => {
  const rowsFor = (src: string, forwarding = true) => {
    const m = new Machine(asm(src));
    m.pipeline.setForwarding(forwarding);
    while (m.step().kind === 'ok');
    return m.pipeline;
  };

  it('has no stalls for independent instructions (CPI -> 1 + fill)', () => {
    const p = rowsFor('addi t0, zero, 1\naddi t1, zero, 2\naddi t2, zero, 3\naddi t3, zero, 4');
    expect(p.stats.stalls).toBe(0);
    expect(p.stats.cycles).toBe(4 + 4);
  });

  it('forwards from EX/MEM and MEM/WB', () => {
    const p = rowsFor('addi t0, zero, 1\nadd t1, t0, t0\nnop\nadd t2, t1, zero');
    expect(p.stats.stalls).toBe(0);
    expect(p.rows[1].forwards[0].from).toBe('EX/MEM');
    expect(p.rows[3].forwards[0].from).toBe('MEM/WB');
  });

  it('stalls one cycle on load-use', () => {
    const p = rowsFor('.data\nv: .word 3\n.text\nla t0, v\nlw t1, 0(t0)\nadd t2, t1, t1');
    expect(p.rows[3].stalls).toBe(1);
    expect(p.rows[3].stallReason).toMatch(/load-use/);
  });

  it('stalls two cycles per dependency without forwarding', () => {
    const p = rowsFor('addi t0, zero, 1\nadd t1, t0, t0', false);
    expect(p.rows[1].stalls).toBe(2);
  });

  it('flushes two instructions on a taken branch', () => {
    const p = rowsFor('beq zero, zero, t\nnop\nnop\nt: addi t0, zero, 1');
    expect(p.rows[0].flushed).toHaveLength(2);
    expect(p.rows[1].IF).toBe(p.rows[0].EX + 1);
    expect(p.stats.flushes).toBe(2);
  });
});
