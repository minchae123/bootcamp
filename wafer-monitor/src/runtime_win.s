        .text
        .globl __chkstk
        .p2align 4
__chkstk:
        # RAX = allocation size. Probe every guard page without moving RSP.
        leaq 8(%rsp), %r10
        movq %rax, %r11
        cmpq $4096, %r11
        jb 2f
1:
        subq $4096, %r10
        testb $0, (%r10)
        subq $4096, %r11
        cmpq $4096, %r11
        jae 1b
2:
        subq %r11, %r10
        testb $0, (%r10)
        retq
        .data
        .globl _fltused
_fltused:
        .long 0
