li x1 5
li x2 10
li x3, 20
add x3 x1 x2
addi x4 x3 2
lui x5 1
sw x3 0(x2)
lw x6 0(x3)
jal x3 8
add x4 x1 x2  
addi x5 x0 3
beq x1, x2, 8      
add x4, x1, x3     
bne x1, x2, 8 
addi x5, x0, 100
blt x1, x2, 8
addi x6, x0, 999
addi x7, x0, 1  