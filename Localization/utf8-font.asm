; NASM -f bin utf8-font.asm. Only the labeled fragments are installed.
; The GOG build inlines its text reader into six layout/draw routines. Feed
; each decoded character into that routine's existing numeric-reference path.
bits 32
org 0x5f8308
%macro font_at 1
    times (%1 - 0x5f8308 - ($ - $$)) db 0
%endmacro
%macro read_char 2
    lea edx, [esi + %1]
    mov ecx, %2
    call decode
%endmacro

font_at 0x5f8308
    read_char ecx, edi
    jmp short 0x5f82d2
font_at 0x5f85b1
    read_char ecx, ebp
    jmp short 0x5f8578
font_at 0x5f899d
    read_char ebx, edi
    mov ecx, [esp + 0x14]
    jmp short 0x5f8938
font_at 0x5f8b76
    read_char ebx, edi
    mov ecx, [esp + 0x10]
    jmp short 0x5f8b44
font_at 0x5f9116
    read_char ebp, edi
    mov ecx, [esp + 0x14]
    jmp short 0x5f90de
font_at 0x5f93ef
    read_char ebp, edi
    mov ecx, [esp + 0x14]
    jmp short 0x5f93bd

font_at 0x5f9e14
    xchg esi, ebp
    read_char ecx, ebp
    mov ebp, esi
    mov esi, eax
    jmp near 0x5f9c78

; AL: leading byte, EDX: its address, ECX: length, ESI: index.
; Return EAX: BMP character, ESI advanced by only the continuation bytes.
; Invalid or unsupported input takes the original single-byte path.
decode:
    movzx eax, al
    cmp al, 0xc2
    jb .return
    cmp al, 0xf0
    jae .return
    sub ecx, esi
    cmp ecx, 2
    jb .return
    push ebx
    movzx ebx, byte [edx + 1]
    lea ebx, [ebx - 128]
    cmp ebx, 63
    ja .done
    cmp al, 0xe0
    jb .two
    cmp ecx, 3
    jb .done
    movzx ecx, byte [edx + 2]
    lea ecx, [ecx - 128]
    cmp ecx, 63
    ja .done
    cmp al, 0xe0
    jne .check_surrogate
    test bl, 32
    jz .done
.check_surrogate:
    cmp al, 0xed
    jne .three
    test bl, 32
    jz .three
.done:
    pop ebx
.return:
    ret

; Keep the original image relocation operands between the fragments intact.
font_at 0x5f9ea1
.three:
    and eax, 15
    shl eax, 6
    or eax, ebx
    mov ebx, ecx
    inc esi
    jmp .last
.two:
    and eax, 31
.last:
    shl eax, 6
    or eax, ebx
    inc esi
    pop ebx
    ret
