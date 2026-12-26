/* The pi32v2 processor of the AC695N: registers, decoder and interpreter. What each instruction does follows the
 * models of pi32v2-isa, which were fitted to real hardware (MIT-0, Julius Vitkauskas). */
#ifndef CPU_H
#define CPU_H
#include <stdint.h>
#include <stddef.h>

typedef uint8_t u8;
typedef uint16_t u16;
typedef uint32_t u32;
typedef int16_t s16;
typedef int32_t s32;
typedef uint64_t u64;
typedef int64_t s64;

#define RAM_SIZE   0x40000u
#define RAM2_BASE  0x800000u
#define RAM2_SIZE  0x10000u
#define FLASH_BASE 0x01E00000u
#define APP_AT     0x4000u                      /* the app area: what the CPU sees at FLASH_BASE */
#define APP_END    0x7C000u
#define XIP_SIZE   (APP_END - APP_AT)
#define ROM_BASE   0x02000000u                  /* the mask ROM and, from it on, an alias of RAM */

typedef struct {
	u16 op;
	u8 size, pair, block;                   /* bytes; run with the next one; an if-block */
	u8 a, b, d, p, q, r, s, t, u, x, y;     /* registers */
	u32 n, m, i, B, e, T, l;                /* numbers (B, T: b and t where they are not registers) */
} Insn;

typedef struct {
	u32 R[16], pc, sp, rets, flags, icfg, sr[16];
	s32 then, els;                          /* in an if-block's then-part: what is left, and its else-part; then < 0: none */
	u32 seq;
	u64 steps;
} Cpu;

extern Cpu cpu;
extern u8 ram[RAM_SIZE], ram2[RAM2_SIZE], xip[XIP_SIZE];

void cpu_reset(void);
void cpu_step(void);
const Insn *cpu_decode(u32 pc);                 /* NULL: nothing decodes there */
void cpu_drop(u32 at, u32 n);                   /* forget what was decoded there */
void cpu_stop(const char *why, u32 at, const char *what);
extern int cpu_stopped;

/* board.c: everything outside RAM and flash */
u32 io_read(u32 a, int n);
void io_write(u32 a, u32 v, int n);

u32 mem_read(u32 a, int n);
void mem_write(u32 a, u32 v, int n);
#endif
