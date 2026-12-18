# RISC-V Simulator · RV32IM

An interactive RISC-V assembler and simulator that runs in the browser, with a visual **5-stage pipeline**.

You write assembly, step through it one instruction at a time (or step back), and see the registers, memory, machine-code encoding and pipeline hazards update with each step.

![Pipeline view](docs/screenshot-pipeline.png)

## Features

**Assembler**
- Two-pass assembler: forward and backward labels, and `.text` / `.data` segments.
- Directives: `.word .half .byte .string .ascii .space .align .equ`.
- 29 pseudo-instructions: `li la mv call ret j beqz bgt not neg`, plus label-based loads and stores.
- ABI register names (`a0`, `sp`, `t1`, …); numbers in decimal, hex, binary or as character literals.
- Error messages point to the exact line and are highlighted in the editor.

**CPU**
- All 40 RV32I base instructions and the 8 RV32M multiply/divide instructions. Division-by-zero and overflow behave as the spec requires.
- Executes the **real 32-bit machine code** it fetches from memory, so self-modifying code works.
- RARS-compatible `ecall` syscalls: print int/string/char/hex, read int/string/char, exit.
- **Step back**: every step can be undone.
- Breakpoints (click the gutter), `ebreak`, and adjustable run speed from 1 instruction/s to max.

**Visualisation**
- **Pipeline:** a cycle-accurate IF → ID → EX → MEM → WB model.
  - Shows forwarding paths (EX/MEM → EX, MEM/WB → EX), load-use stalls and branch flushes.
  - Branches use predict-not-taken and are resolved in EX.
  - Includes an animated datapath, a timing chart, a cycle scrubber and live CPI.
  - A toggle turns forwarding off so you can compare.
- **Instruction encoding:** each 32-bit word is split into colour-coded opcode / rd / funct3 / rs1 / rs2 / funct7 / imm fields.
- **Execute view:** addresses, machine code, expanded basic instructions and source lines side by side.
- **Memory viewer:** word or byte view, ASCII column, recent loads and stores highlighted, and jumping to a label.
- **Registers:** values in hex, signed, unsigned or binary, with the registers read and written by the last instruction highlighted.

![Execute view](docs/screenshot-execute.png)

## Getting started

```bash
npm install
npm run dev      # http://localhost:5173
npm test         # assembler, CPU, and pipeline test suite
npm run build    # static site in dist/
```

Pick a program from **Examples…** to start:
- Welcome tour
- Fibonacci
- Recursive factorial
- Bubble sort
- Pipeline hazards demo
- GCD/LCM
- Console input
- Self-modifying code

### Keyboard shortcuts

| Keys | Action |
| --- | --- |
| `Ctrl/⌘ + B` | Assemble |
| `Ctrl/⌘ + Enter`, `F5` | Run / pause |
| `F10`, `Alt + .` | Step |
| `Shift + F10`, `Alt + ,` | Step back |
| `Alt + R` | Reset |
<!-- 
## Deploying

`.github/workflows/deploy.yml` tests, builds and publishes the site to GitHub Pages on every push to `main`. To turn it on, go to **Settings → Pages → Source** and choose **GitHub Actions**.

## Project structure

```
src/
  core/
    isa.ts          instruction table, registers, memory map
    encoding.ts     encode / decode / disassemble, bit-field layout
    assembler.ts    two-pass assembler + pseudo-instruction expansion
    machine.ts      CPU, syscalls, undo history
    memory.ts       sparse paged little-endian memory
    pipeline.ts     5-stage pipeline timing model (hazards, forwarding, flushes)
    core.test.ts    test suite (encodings checked against the spec, examples run end-to-end)
  components/       React UI: editor (CodeMirror), pipeline, memory, registers, …
  useSimulator.ts   run loop, breakpoints, input handling
legacy/             the original C++ terminal simulator
```

The memory map matches RARS: `.text` starts at `0x00400000`, `.data` at `0x10010000`, `sp` = `0x7fffeffc` and `gp` = `0x10008000`. Execution begins at `main` if that label exists. -->

<!-- Built with TypeScript, React, Vite and CodeMirror 6. -->
