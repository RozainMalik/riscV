export interface Example {
  id: string;
  title: string;
  description: string;
  source: string;
  /** Console input fed to the program in tests. */
  input?: string;
  /** Expected console output (used by the test-suite). */
  expect?: string;
}

export const EXAMPLES: Example[] = [
  {
    id: 'welcome',
    title: 'Welcome tour',
    description: 'Labels, data, syscalls and a loop. Start here.',
    expect: 'Hello, RISC-V!\nCounting down: 5 4 3 2 1 liftoff!\n',
    source: `# ---------------------------------------------
#  Welcome to the RISC-V Simulator  (RV32IM)
#
#  1. Press  Assemble  (or Ctrl/Cmd+B)
#  2. Step with  Step  (F10 or Alt+.) and watch the
#     registers, memory and pipeline update.
#  3. Click the gutter to set breakpoints, then
#     Run (Ctrl/Cmd+Enter).
# ---------------------------------------------

        .data
greeting:   .string "Hello, RISC-V!\\n"
countdown:  .string "Counting down: "
liftoff:    .string "liftoff!\\n"

        .text
main:
        la   a0, greeting        # pseudo: auipc + addi
        li   a7, 4               # syscall 4 = PrintString
        ecall

        la   a0, countdown
        ecall

        li   t0, 5               # loop counter
loop:
        mv   a0, t0
        li   a7, 1               # PrintInt
        ecall
        li   a0, ' '
        li   a7, 11              # PrintChar
        ecall
        addi t0, t0, -1
        bnez t0, loop            # pseudo: bne t0, zero, loop

        la   a0, liftoff
        li   a7, 4
        ecall

        li   a7, 10              # Exit
        ecall
`,
  },
  {
    id: 'fibonacci',
    title: 'Fibonacci (array in memory)',
    description: 'Computes the first 12 Fibonacci numbers, stores them with sw and prints them.',
    expect: '0 1 1 2 3 5 8 13 21 34 55 89 \n',
    source: `# Fill an array with Fibonacci numbers, then print it.
        .data
n:      .word 12
fib:    .space 48               # 12 words

        .text
main:
        lw   s0, n               # pseudo: auipc + lw
        la   s1, fib
        li   t0, 0               # fib(0)
        li   t1, 1               # fib(1)
        mv   t2, s1              # write pointer
        mv   t3, s0              # remaining
fill:
        sw   t0, 0(t2)
        add  t4, t0, t1          # next = a + b
        mv   t0, t1
        mv   t1, t4
        addi t2, t2, 4
        addi t3, t3, -1
        bnez t3, fill

        # print them
        mv   t2, s1
        mv   t3, s0
print:
        lw   a0, 0(t2)
        li   a7, 1
        ecall
        li   a0, ' '
        li   a7, 11
        ecall
        addi t2, t2, 4
        addi t3, t3, -1
        bgtz t3, print

        li   a0, '\\n'
        li   a7, 11
        ecall
        li   a7, 10
        ecall
`,
  },
  {
    id: 'factorial',
    title: 'Recursive factorial (stack + M-ext)',
    description: 'Recursion with call/ret, a stack frame on sp and the mul instruction.',
    expect: '10! = 3628800\n',
    source: `# Recursive factorial: shows the calling convention and the stack.
        .data
msg:    .string "10! = "

        .text
main:
        li   a0, 10
        call fact                # jal ra, fact
        mv   s0, a0

        la   a0, msg
        li   a7, 4
        ecall
        mv   a0, s0
        li   a7, 1
        ecall
        li   a0, '\\n'
        li   a7, 11
        ecall
        li   a7, 10
        ecall

# int fact(int n) { return n <= 1 ? 1 : n * fact(n - 1); }
fact:
        addi sp, sp, -8          # push frame
        sw   ra, 4(sp)
        sw   a0, 0(sp)
        li   t0, 1
        bgt  a0, t0, recurse     # pseudo: blt t0, a0, recurse
        li   a0, 1
        addi sp, sp, 8
        ret
recurse:
        addi a0, a0, -1
        call fact
        lw   t1, 0(sp)           # restore n
        mul  a0, a0, t1          # RV32M multiply
        lw   ra, 4(sp)
        addi sp, sp, 8           # pop frame
        ret
`,
  },
  {
    id: 'bubble',
    title: 'Bubble sort',
    description: 'Sorts a .word array in place. Great for watching memory change.',
    expect: 'Before: 29 -4 17 3 88 0 42 -15 \nAfter:  -15 -4 0 3 17 29 42 88 \n',
    source: `# In-place bubble sort of a word array.
        .data
array:  .word 29, -4, 17, 3, 88, 0, 42, -15
len:    .word 8
before: .string "Before: "
after:  .string "After:  "

        .text
main:
        la   a0, before
        li   a7, 4
        ecall
        jal  print_array

        la   s0, array
        lw   s1, len
        addi s2, s1, -1          # outer = n - 1
outer:
        blez s2, done
        li   t0, 0               # i = 0
        mv   t1, s0              # p = &array[0]
inner:
        bge  t0, s2, next_pass
        lw   t2, 0(t1)
        lw   t3, 4(t1)
        ble  t2, t3, no_swap
        sw   t3, 0(t1)           # swap
        sw   t2, 4(t1)
no_swap:
        addi t0, t0, 1
        addi t1, t1, 4
        j    inner
next_pass:
        addi s2, s2, -1
        j    outer
done:
        la   a0, after
        li   a7, 4
        ecall
        jal  print_array
        li   a7, 10
        ecall

print_array:
        la   t4, array
        lw   t5, len
pa_loop:
        beqz t5, pa_end
        lw   a0, 0(t4)
        li   a7, 1
        ecall
        li   a0, ' '
        li   a7, 11
        ecall
        addi t4, t4, 4
        addi t5, t5, -1
        j    pa_loop
pa_end:
        li   a0, '\\n'
        li   a7, 11
        ecall
        ret
`,
  },
  {
    id: 'hazards',
    title: 'Pipeline hazards demo',
    description: 'Data hazards, load-use stalls and branch flushes. Open the Pipeline tab.',
    expect: '',
    source: `# Step through this and watch the Pipeline tab.
# Toggle "Forwarding" to compare stall counts and CPI.
        .data
vals:   .word 7, 35

        .text
main:
        la   s0, vals

        # 1) RAW hazard resolved by EX/MEM -> EX forwarding
        addi t0, zero, 10
        add  t1, t0, t0          # needs t0 from the previous instruction

        # 2) MEM/WB -> EX forwarding (one instruction in between)
        addi t2, zero, 3
        nop
        sub  t3, t2, t1

        # 3) Load-use hazard: 1 stall even with forwarding
        lw   t4, 0(s0)
        add  t5, t4, t4          # needs t4 straight from the load

        # 4) Control hazard: taken branch flushes 2 wrong-path instructions
        lw   a1, 4(s0)
        beq  zero, zero, skip
        addi a2, zero, 111       # never executed (flushed)
        addi a3, zero, 222       # never executed (flushed)
skip:
        mul  a4, t5, a1          # 14 * 35 = 490
        li   a7, 10
        ecall
`,
  },
  {
    id: 'gcd',
    title: 'GCD & LCM (div / rem)',
    description: 'Euclid’s algorithm with the RV32M rem and div instructions.',
    expect: 'gcd(462, 1071) = 21\nlcm(462, 1071) = 23562\n',
    source: `# gcd via Euclid's algorithm, lcm = a / gcd * b
        .data
s_gcd:  .string "gcd(462, 1071) = "
s_lcm:  .string "lcm(462, 1071) = "
        .equ A, 462
        .equ B, 1071

        .text
main:
        li   a0, A
        li   a1, B
        call gcd
        mv   s0, a0              # s0 = gcd

        la   a0, s_gcd
        li   a7, 4
        ecall
        mv   a0, s0
        li   a7, 1
        ecall
        li   a0, '\\n'
        li   a7, 11
        ecall

        li   t0, A
        div  t0, t0, s0          # a / gcd
        li   t1, B
        mul  s1, t0, t1          # * b

        la   a0, s_lcm
        li   a7, 4
        ecall
        mv   a0, s1
        li   a7, 1
        ecall
        li   a0, '\\n'
        li   a7, 11
        ecall
        li   a7, 10
        ecall

gcd:    # a0 = gcd(a0, a1)
        beqz a1, gcd_end
        rem  t0, a0, a1
        mv   a0, a1
        mv   a1, t0
        j    gcd
gcd_end:
        ret
`,
  },
  {
    id: 'input',
    title: 'Console input',
    description: 'Reads integers with ReadInt and prints their sum and product.',
    input: '6\n7\n',
    expect: 'Enter a: 6\nEnter b: 7\na + b = 13\na * b = 42\n',
    source: `# Reads two integers from the console.
        .data
pa:     .string "Enter a: "
pb:     .string "Enter b: "
ssum:   .string "a + b = "
sprod:  .string "\\na * b = "

        .text
main:
        la   a0, pa
        li   a7, 4
        ecall
        li   a7, 5               # ReadInt -> a0
        ecall
        mv   s0, a0

        la   a0, pb
        li   a7, 4
        ecall
        li   a7, 5
        ecall
        mv   s1, a0

        la   a0, ssum
        li   a7, 4
        ecall
        add  a0, s0, s1
        li   a7, 1
        ecall

        la   a0, sprod
        li   a7, 4
        ecall
        mul  a0, s0, s1
        li   a7, 1
        ecall
        li   a0, '\\n'
        li   a7, 11
        ecall
        li   a7, 10
        ecall
`,
  },
  {
    id: 'selfmod',
    title: 'Self-modifying code',
    description: 'Rewrites one of its own instructions in memory, which shows that the CPU executes real machine code.',
    expect: '42\n',
    source: `# The CPU fetches 32-bit words from memory, so code can rewrite itself.
# We overwrite "addi a0, zero, 1" with the encoding of "addi a0, zero, 42".
        .data
new_instr: .word 0x02a00513      # machine code for: addi a0, zero, 42

        .text
main:
        lw   t0, new_instr
        la   t1, patch_me
        sw   t0, 0(t1)           # patch the instruction below
patch_me:
        addi a0, zero, 1         # ... becomes addi a0, zero, 42
        li   a7, 1
        ecall
        li   a0, '\\n'
        li   a7, 11
        ecall
        li   a7, 10
        ecall
`,
  },
];
