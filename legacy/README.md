# Legacy terminal simulator

The original C++ command-line version of this project, kept for reference.

```bash
g++ -std=c++17 -o simulator simulator.cpp && ./simulator   # then enter e.g. r.asm
```

The new web assembler still accepts this whitespace-separated syntax (`add x5 x6 x7`, `lw x6 0(x3)`),
so these `.asm` files can be pasted straight into the web editor.
