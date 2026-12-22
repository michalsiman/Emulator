/* pi32v2 interpreter. See cpu.h. Flags: bit 3 N, bit 2 Z, bit 1 C, bit 0 V.
 *
 * tests/insn_test.py compares each instruction here with its model in pi32v2-isa; tests/boot_test.py compares whole
 * runs of the firmware with the Python emulator of Open UV-5R Mini. */
#include "cpu.h"
#include <string.h>
#include <math.h>

typedef struct { u8 shift, len; } IsaRun;
typedef struct { u8 slot, kind, width, runs; short scale; int add, zero; IsaRun run[6]; } IsaField;
typedef struct { u64 mask, value; u16 op; u8 words, pair, block; u16 first; u8 fields; } IsaForm;
enum { K_RAW, K_HI, K_PAIR, K_BIT, K_INVBIT, K_MODIMM, K_UIMM, K_SIMM };
enum { S_NONE, R_a, R_b, R_d, R_p, R_q, R_r, R_s, R_t, R_u, R_x, R_y, N_n, N_m, N_i, N_b, N_e, N_t, N_l };
#define ISA_TABLES
#include "isa_gen.h"

Cpu cpu;
u8 ram[RAM_SIZE], ram2[RAM2_SIZE], xip[XIP_SIZE];
int cpu_stopped;

/* ---- decoder ---- */

#define POOL 0x20000                            /* decoded instructions kept; when full, all are forgotten */
static Insn pool[POOL];
static u32 used = 1;
static u32 at_flash[XIP_SIZE / 2], at_ram[RAM_SIZE / 2];
static u8 ram_code[RAM_SIZE >> 8];              /* pages of RAM that code was decoded from */

static u32 modimm(u32 raw)
{
	if (raw >> 10 == 0) {
		u32 v = raw & 0xFF;
		switch (raw >> 8 & 3) {
		case 0: return v;
		case 1: return v * 0x00010001u;
		case 2: return v * 0x01000100u;
		default: return v * 0x01010101u;
		}
	}
	u32 rot = raw >> 7, b = 0x80 | (raw & 0x7F);
	return b >> rot | b << (32 - rot);
}

static u32 field(const IsaField *f, u64 v)
{
	u32 r = 0;
	for (int k = 0; k < f->runs; k++)
		r = (f->run[k].len < 32 ? r << f->run[k].len : 0) | (u32)(v >> f->run[k].shift & ((1ull << f->run[k].len) - 1));
	switch (f->kind) {
	case K_HI: return r + 8;
	case K_PAIR: return r * 2;
	case K_BIT: return 1u << (r & 31);
	case K_INVBIT: return ~(1u << (r & 31));
	case K_MODIMM: return modimm(r) ^ (f->add ? 0xFFFFFFFFu : 0);
	case K_SIMM:
		if (f->width < 32 && r >> (f->width - 1) & 1)
			r -= 1u << f->width;
		/* fallthrough */
	case K_UIMM:
		if (!r && f->zero)
			return (u32)f->zero;
		return r * (u32)(s32)f->scale + (u32)f->add;
	default: return r;
	}
}

static int decode_bytes(const u8 *b, int have, Insn *o)
{
	u64 w[4] = {0};
	for (int n = 1; n <= 3; n++) {
		w[n] = w[n - 1] << 16;
		if (2 * n <= have)
			w[n] |= (u64)(b[2 * n - 2] | b[2 * n - 1] << 8);
	}
	for (size_t k = 0; k < sizeof kIsaForm / sizeof *kIsaForm; k++) {
		const IsaForm *f = &kIsaForm[k];
		u64 v = w[f->words];
		if (2 * f->words > have || (v & f->mask) != f->value)
			continue;
		memset(o, 0, sizeof *o);
		o->op = f->op;
		o->size = 2 * f->words;
		o->pair = f->pair;
		o->block = f->block;
		for (int j = 0; j < f->fields; j++) {
			const IsaField *d = &kIsaField[f->first + j];
			u32 x = field(d, v);
			switch (d->slot) {
			case R_a: o->a = x; break;
			case R_b: o->b = x; break;
			case R_d: o->d = x; break;
			case R_p: o->p = x; break;
			case R_q: o->q = x; break;
			case R_r: o->r = x; break;
			case R_s: o->s = x; break;
			case R_t: o->t = x; break;
			case R_u: o->u = x; break;
			case R_x: o->x = x; break;
			case R_y: o->y = x; break;
			case N_n: o->n = x; break;
			case N_m: o->m = x; break;
			case N_i: o->i = x; break;
			case N_b: o->B = x; break;
			case N_e: o->e = x; break;
			case N_t: o->T = x; break;
			case N_l: o->l = x; break;
			default: break;
			}
		}
		return 1;
	}
	return 0;
}

static void drop_all(void)
{
	memset(at_flash, 0, sizeof at_flash);
	memset(at_ram, 0, sizeof at_ram);
	memset(ram_code, 0, sizeof ram_code);
	used = 1;
}

const Insn *cpu_decode(u32 pc)
{
	u32 *slot, o;
	const u8 *b;
	int have;
	if (pc - FLASH_BASE < XIP_SIZE - 6) {
		o = pc - FLASH_BASE;
		slot = &at_flash[o >> 1];
		b = xip + o;
	} else {
		o = pc >= ROM_BASE ? pc - ROM_BASE : pc;
		if (o >= RAM_SIZE - 6)
			return NULL;
		slot = &at_ram[o >> 1];
		b = ram + o;
	}
	have = 6;
	if (*slot)
		return &pool[*slot];
	if (used == POOL) {
		drop_all();
	}
	if (!decode_bytes(b, have, &pool[used]))
		return NULL;
	if (b >= ram && b < ram + RAM_SIZE) {
		ram_code[o >> 8] = 1;
		ram_code[(o + 5) >> 8] = 1;
	}
	*slot = used;
	return &pool[used++];
}

void cpu_drop(u32 at, u32 n)
{
	for (u32 a = at & ~1u; a < at + n; a += 2)
		if (a - FLASH_BASE < XIP_SIZE)
			at_flash[(a - FLASH_BASE) >> 1] = 0;
}

/* ---- memory ---- */

static void ram_dirty(u32 o)
{
	u32 p = o >> 8;
	if (!ram_code[p])
		return;
	/* code that starts up to 5 bytes before the page may reach into it */
	u32 lo = p ? (p << 7) - 3 : 0;
	memset(&at_ram[lo], 0, ((p + 1) * 128 - lo) * sizeof *at_ram);
	ram_code[p] = 0;
}

u32 mem_read(u32 a, int n)
{
	const u8 *b;
	if (a <= RAM_SIZE - 4)
		b = ram + a;
	else if (a - FLASH_BASE <= XIP_SIZE - 4)
		b = xip + (a - FLASH_BASE);
	else if (a - ROM_BASE <= RAM_SIZE - 4)
		b = ram + (a - ROM_BASE);
	else if (a - RAM2_BASE <= RAM2_SIZE - 4)
		b = ram2 + (a - RAM2_BASE);
	else if (a < RAM_SIZE) {                /* the last bytes of RAM */
		u32 v = 0;
		for (int k = 0; k < n && a + k < RAM_SIZE; k++)
			v |= (u32)ram[a + k] << 8 * k;
		return v;
	} else
		return io_read(a, n);
	return n == 1 ? b[0] : n == 2 ? (u32)(b[0] | b[1] << 8) : (u32)b[0] | (u32)b[1] << 8 | (u32)b[2] << 16 | (u32)b[3] << 24;
}

void mem_write(u32 a, u32 v, int n)
{
	u8 *b;
	if (a - ROM_BASE < RAM_SIZE)
		a -= ROM_BASE;
	if (a < RAM_SIZE && a + n <= RAM_SIZE) {
		if (ram_code[a >> 8])
			ram_dirty(a);
		if (ram_code[(a + n - 1) >> 8])
			ram_dirty(a + n - 1);
		b = ram + a;
	} else if (a - RAM2_BASE <= RAM2_SIZE - 4)
		b = ram2 + (a - RAM2_BASE);
	else {
		io_write(a, v, n);
		return;
	}
	for (int k = 0; k < n; k++)
		b[k] = v >> 8 * k;
}

/* ---- arithmetic ---- */

#define R cpu.R
#define F cpu.flags

static inline u32 nz(u32 r) { return (r >> 28 & 8) | (r ? 0 : 4); }

static inline u32 setnz(u32 r) { F = (F & 3) | nz(r); return r; }

static inline u32 addf(u32 a, u32 b, u32 c)
{
	u64 s = (u64)a + b + c;
	u32 r = (u32)s;
	F = nz(r) | (u32)(s >> 31 & 2) | (((a ^ r) & (b ^ r)) >> 31);
	return r;
}

enum { LSL, LSR, ASR, SHL3 };

static u32 shift32(int kind, u32 x, u32 c, int flags)
{
	u32 cy = F >> 1 & 1, r = x;
	if (c > 32)
		c = 32;
	if (c) {
		s64 v;
		switch (kind) {
		case LSL: r = c < 32 ? x << c : 0; cy = x >> (32 - c) & 1; break;
		case LSR: r = c < 32 ? x >> c : 0; cy = x >> (c - 1) & 1; break;
		case ASR: r = (u32)((s64)(s32)x >> c); cy = x >> (c - 1) & 1; break;
		default:
			v = (s64)(s32)x * (s64)(1ll << c);
			r = v > 0x7FFFFFFFll ? 0x7FFFFFFFu : v < -0x80000000ll ? 0x80000000u : (u32)v;
			cy = x >> (32 - c) & 1;
		}
	}
	if (flags)
		F = nz(r) | cy << 1 | (F & 1);
	return r;
}

static void shift_pair(int kind, int p, u32 c)
{
	u64 x = R[p] | (u64)R[p + 1] << 32, r = x;
	u32 cy = F >> 1 & 1;
	if (c > 64)
		c = 64;
	if (c) {
		switch (kind) {
		case LSL: r = c < 64 ? x << c : 0; cy = x >> (64 - c) & 1; break;
		case LSR: r = c < 64 ? x >> c : 0; cy = x >> (c - 1) & 1; break;
		case ASR: r = (u64)((s64)x >> (c < 64 ? c : 63)); cy = x >> (c - 1) & 1; break;
		default: {
			s64 s = (s64)x;
			int lost = c == 64 ? s != 0 : (s64)((u64)s << c) >> c != s;
			r = lost ? (s < 0 ? 1ull << 63 : ~(1ull << 63)) : x << c;
			cy = x >> (64 - c) & 1;
		}
		}
	}
	R[p] = (u32)r;
	R[p + 1] = (u32)(r >> 32);
	F = (F & 13) | cy << 1;
}

/* a register pair shifted right, then cut to 32 bits */
static u32 pair_right(int s, u32 c, int sgn)
{
	u64 x = R[s] | (u64)R[s + 1] << 32;
	u32 r, cy;
	if (c > 64)
		c = 64;
	cy = c ? x >> (c - 1) & 1 : 0;
	if (sgn) {
		s64 v = (s64)x >> (c < 63 ? c : 63);
		r = v > 0x7FFFFFFFll ? 0x7FFFFFFFu : v < -0x80000000ll ? 0x80000000u : (u32)v;
	} else {
		u64 v = c < 64 ? x >> c : 0;
		r = v > 0xFFFFFFFFull ? 0xFFFFFFFFu : (u32)v;
	}
	F = nz(r) | cy << 1 | (F & 1);
	return r;
}

static u32 rorc(u32 x, u32 c)
{
	u32 cin = F >> 1 & 1, k;
	u64 v = (u64)cin << 32 | x, m = (1ull << 33) - 1;
	if (c > 32)
		c = 32;
	k = (33 - c) % 33;
	v = (v << k | v >> (33 - k)) & m;
	u32 r = (u32)v;
	F = nz(r) | (u32)(v >> 32) << 1 | (F & 1);
	return r;
}

static inline u32 bitcount(u32 x) { return (u32)__builtin_popcount(x); }

static u32 uextra(u32 x, u32 p, u32 l)
{
	u32 w = p >= 32 ? 0 : l < 32 - p ? l : 32 - p;
	return w == 0 ? 0 : w == 32 ? x : x >> p & ((1u << w) - 1);
}

static u32 sextra(u32 x, u32 p, u32 l)
{
	u32 v = x >> p;
	if (!l)
		return 0;
	if (l >= 32)
		return v;
	v &= (1u << l) - 1;
	return (v ^ 1u << (l - 1)) - (1u << (l - 1));
}

static u32 insert(u32 old, u32 x, u32 p, u32 l)
{
	u32 w = l < 32 - p ? l : 32 - p, m = w == 32 ? 0xFFFFFFFFu : ((1u << w) - 1) << p;
	return (old & ~m) | (x << p & m);
}

static u32 divide(u32 a, u32 b, int sgn)
{
	u32 q = 0;
	if (b) {
		if (!sgn)
			q = a / b;
		else {
			u32 ua = (s32)a < 0 ? 0u - a : a, ub = (s32)b < 0 ? 0u - b : b;
			q = ua / ub;
			if ((s32)(a ^ b) < 0)
				q = 0u - q;
		}
	}
	return setnz(q);
}

static void divide_pair(int r, int s, u32 b, int sgn)
{
	u64 a = R[s] | (u64)R[s + 1] << 32, q = 0;
	if (b) {
		if (!sgn)
			q = a / b;
		else {
			u64 ua = (s64)a < 0 ? 0ull - a : a;
			u32 ub = (s32)b < 0 ? 0u - b : b;
			q = ua / ub;
			if (((s64)a < 0) != ((s32)b < 0))
				q = 0ull - q;
		}
	}
	R[r] = (u32)q;
	R[r + 1] = (u32)(q >> 32);
}

/* 64-bit multiply and accumulate: acc 0 none, 1 add, -1 subtract. C: the carry, or no borrow */
static void mac(int r, u64 product, int acc)
{
	u64 old = R[r] | (u64)R[r + 1] << 32, v = product;
	if (acc > 0) {
		v = old + product;
		F = (F & 13) | (u32)(v < old) << 1;
	} else if (acc < 0) {
		v = old - product;
		F = (F & 13) | (u32)(old >= product) << 1;
	}
	R[r] = (u32)v;
	R[r + 1] = (u32)(v >> 32);
}

/* ---- floating point: nearest, ties to even; any NaN gives 0x7F800001 ---- */

static inline float tof(u32 v) { float f; memcpy(&f, &v, 4); return f; }
static inline u32 fromf(float f) { u32 v; memcpy(&v, &f, 4); return f != f ? 0x7F800001u : v; }
static inline int isnanb(u32 v) { return (v & 0x7FFFFFFF) > 0x7F800000; }

static u32 fp2(int k, u32 a, u32 b)
{
	volatile float x = tof(a), y = tof(b), z;
	z = k == '+' ? x + y : k == '-' ? x - y : k == '*' ? x * y : x / y;
	return fromf(z);
}

static u32 fcmp(u32 a, u32 b)
{
	if (isnanb(a) || isnanb(b))
		return 3;
	return tof(a) < tof(b) ? 8 : tof(a) > tof(b) ? 2 : 6;
}

static u32 fminmax(u32 a, u32 b, int max)
{
	F = fcmp(a, b);
	if (isnanb(a))
		return b;
	if (isnanb(b))
		return a;
	if (!((a | b) & 0x7FFFFFFF))
		return max ? a & b : a | b;
	return F == (max ? 2u : 8u) ? a : b;
}

static double rounded(double v, int mode)       /* 0 even, 1 trunc, 2 ceil, 3 floor */
{
	if (mode == 1)
		return trunc(v);
	if (mode == 2)
		return ceil(v);
	if (mode == 3)
		return floor(v);
	double f = floor(v), d = v - f;
	return d > 0.5 || (d == 0.5 && f / 2 != floor(f / 2)) ? f + 1 : f;
}

static u32 ftoint(u32 a, int mode, int sgn)
{
	double lo = sgn ? -2147483648.0 : 0, hi = sgn ? 2147483647.0 : 4294967295.0, v;
	if ((a & 0x7F800000) == 0x7F800000)
		v = a >> 31 ? lo : hi;
	else {
		v = rounded(tof(a), mode);
		v = v < lo ? lo : v > hi ? hi : v;
	}
	return sgn ? (u32)(s32)v : (u32)v;
}

static u32 ftof(u32 a, int mode)
{
	if (isnanb(a))
		return (a & 0x80000000) | 0x7FC00000;
	if ((a & 0x7FFFFFFF) == 0x7F800000)
		return a;
	u32 r = fromf((float)rounded(tof(a), mode));
	return (r & 0x7FFFFFFF) | (a & 0x80000000);
}

/* ---- special registers ---- */

static u32 get_sr(int s)
{
	switch (s) {
	case 3: return cpu.rets;
	case 5: return F;
	case 11: return cpu.icfg;
	case 14: return cpu.sp;
	case 15: return cpu.pc;
	default: return cpu.sr[s];
	}
}

static void set_sr(int s, u32 v)
{
	switch (s) {
	case 3: cpu.rets = v & 0x07FFFFFE; break;
	case 5: F = v & 15; break;
	case 11: cpu.icfg = v; break;
	case 14: cpu.sp = v; break;
	case 0: case 1: case 2: cpu.sr[s] = v & 0x07FFFFFE; break;
	default: cpu.sr[s] = v;
	}
}

/* ---- stack lists: the lowest register at the lowest address, rets or pc at the top ---- */

static u32 rlist(u32 k) { return k < 4 ? 0xFu & ~((1u << k) - 1) : ((2u << k) - 1) & ~0xFu; }

static void push(u32 mask, int rets)
{
	u32 a = cpu.sp -= 4 * (bitcount(mask) + rets), v[17];
	int n = 0;
	for (int r = 0; r < 16; r++)
		if (mask >> r & 1)
			v[n++] = R[r];
	if (rets)
		v[n++] = cpu.rets & 0x07FFFFFE;
	for (int k = 0; k < n; k++)
		mem_write(a + 4 * k, v[k], 4);
}

static u32 pop(u32 mask, int more)              /* returns the word on top when `more` */
{
	u32 a = cpu.sp, top = 0;
	for (int r = 0; r < 16; r++)
		if (mask >> r & 1) {
			R[r] = mem_read(a, 4);
			a += 4;
		}
	if (more) {
		top = mem_read(a, 4);
		a += 4;
	}
	cpu.sp = a;
	return top;
}

static void list_mem(const Insn *o, int store, int update, int pre)
{
	u32 mask = o->n & 0xFFFF, base = R[o->r], len = 4 * bitcount(mask), a = pre ? base - len : base;
	for (int r = 0; r < 16; r++)
		if (mask >> r & 1) {
			if (store)
				mem_write(a, r == o->r ? base : R[r], 4);
			else
				R[r] = mem_read(a, 4);
			a += 4;
		}
	if (update && (store || !(mask >> o->r & 1)))
		R[o->r] = pre ? base - len : base + len;
}

/* ---- the instructions ---- */

void cpu_stop(const char *why, u32 at, const char *what)
{
	extern void board_stopped(const char *, u32, const char *);
	cpu_stopped = 1;
	board_stopped(why, at, what);
}

#define S32(x) ((s32)(x))

/* the condition of a branch or an if-block, or -1 */
static int condition(const Insn *o)
{
	u32 a = R[o->r];
	switch (o->op) {
#define REL(id, b, e) case id: { u32 B = (b); (void)B; return (e); }
#define SHAPES(c, op, uns) \
	REL(I_b##c##_rr, R[o->s], a op B) REL(I_b##c##_rr_l, R[o->s], a op B) REL(I_b##c##_ri, o->i, a op B) \
	REL(I_b##c##_ri_l, o->i, a op B) REL(I_b##c##_ri_l_modimm, o->i, a op B) \
	REL(I_if_##c##_rr, R[o->s], a op B) REL(I_if_##c##_ri_modimm, o->n, a op B) REL(I_if_##c##_ri_s12, o->n, a op B)
	SHAPES(eq, ==, 1) SHAPES(ne, !=, 1) SHAPES(ge, >=, 1) SHAPES(lt, <, 1) SHAPES(gt, >, 1) SHAPES(le, <=, 1)
#define SIGNED(c, op) \
	REL(I_b##c##s_rr, R[o->s], S32(a) op S32(B)) REL(I_b##c##s_rr_l, R[o->s], S32(a) op S32(B)) \
	REL(I_b##c##s_ri, o->i, S32(a) op S32(B)) REL(I_b##c##s_ri_l, o->i, S32(a) op S32(B)) \
	REL(I_b##c##s_ri_l_modimm, o->i, S32(a) op S32(B)) REL(I_ifs_##c##_rr, R[o->s], S32(a) op S32(B)) \
	REL(I_ifs_##c##_ri_modimm, o->n, S32(a) op S32(B)) REL(I_ifs_##c##_ri_s12, o->n, S32(a) op S32(B))
	SIGNED(ge, >=) SIGNED(lt, <) SIGNED(gt, >) SIGNED(le, <=)
	REL(I_beq_and_rr, R[o->s], !(a & B)) REL(I_bne_and_rr, R[o->s], !!(a & B))
	REL(I_beq_and_ri, o->n, !(a & B)) REL(I_bne_and_ri, o->n, !!(a & B))
	REL(I_beq_and_modimm_ri_l, o->i, !(a & B)) REL(I_bne_and_modimm_ri_l, o->i, !!(a & B))
	REL(I_if_eq_and_rr, R[o->s], !(a & B)) REL(I_if_ne_and_rr, R[o->s], !!(a & B))
	REL(I_if_eq_and_rm, o->n, !(a & B)) REL(I_if_ne_and_rm, o->n, !!(a & B))
	/* floats: an unordered pair takes the u forms only */
#define FLOATS(c, set) \
	case I_bf##c##_rr: case I_bf##c##_rr_l: case I_iff_##c##_rr: return !!(1u << fcmp(a, R[o->s]) & (set));
#define LT (1u << 8)
#define GT (1u << 2)
#define EQ (1u << 6)
#define UN (1u << 3)
	FLOATS(eq, EQ) FLOATS(une, LT | GT | UN) FLOATS(ge, GT | EQ) FLOATS(lt, LT) FLOATS(gt, GT) FLOATS(le, LT | EQ)
	FLOATS(uge, GT | EQ | UN) FLOATS(ult, LT | UN) FLOATS(ugt, GT | UN) FLOATS(ule, LT | EQ | UN)
	default: return -1;
	}
}

/* one instruction, with cpu.pc at it; leaves cpu.pc at the next one */
static void exec(const Insn *o)
{
	u32 pc = cpu.pc, end = pc + o->size, a, v;
	int c;
	cpu.pc = end;
	switch (o->op) {
	case I_nop: case I_csync: case I_ssync: case I_idle: case I_flush: case I_flushinv: case I_iflush: case I_pfetch:
	case I_lockset: case I_lockclr: case I_sevl: case I_sevg: case I_wfe: case I_btbclr:
		break;
	case I_mov_rr: R[o->x] = R[o->y]; break;
	case I_mov_pair: a = R[o->s]; v = R[o->s + 1]; R[o->d] = a; R[o->d + 1] = v; break;
	case I_mov_half:
		v = o->m ? R[o->s] >> 16 : R[o->s] & 0xFFFF;
		R[o->r] = o->n ? (R[o->r] & 0xFFFF) | v << 16 : (R[o->r] & 0xFFFF0000) | v;
		break;
	case I_li_u8: case I_li_u32: case I_li_modimm: case I_li_neg5: case I_li_s16: R[o->r] = o->n; break;
	case I_li_zero_hi: R[o->r] = 0; break;
	case I_li_zero_pair: R[o->p] = R[o->p + 1] = 0; break;
	case I_li_half: R[o->r] = o->n ? (R[o->r] & 0xFFFF) | o->m << 16 : (R[o->r] & 0xFFFF0000) | o->m; break;
	case I_li_byte: R[o->r] = (R[o->r] & ~(0xFFu << 8 * o->n)) | o->m << 8 * o->n; break;

	case I_add_rrr: R[o->d] = addf(R[o->a], R[o->b], 0); break;
	case I_add_rrr_l: R[o->r] = addf(R[o->s], R[o->t], 0); break;
	case I_add_rr: R[o->d] = addf(R[o->d], R[o->s], 0); break;
	case I_add_rri: R[o->d] = addf(R[o->s], o->n, 0); break;
	case I_add_modimm_rri: case I_add_s14_rri: R[o->r] = addf(R[o->s], o->n, 0); break;
	case I_add_ri_neg7: case I_add_ri_u5: case I_add_ri_u5_hi: case I_add_ri_u6_hi: R[o->r] = addf(R[o->r], o->n, 0); break;
	case I_addc_rrr: R[o->r] = addf(R[o->s], R[o->t], F >> 1 & 1); break;
	case I_sub_rrr: R[o->d] = addf(R[o->a], ~R[o->b], 1); break;
	case I_sub_rrr_l: R[o->r] = addf(R[o->s], ~R[o->t], 1); break;
	case I_sub_modimm_rri: R[o->r] = addf(R[o->s], ~o->n, 1); break;
	case I_rsub_modimm_rri: R[o->r] = addf(o->n, ~R[o->s], 1); break;
	case I_subc_rrr: R[o->r] = addf(R[o->s], ~R[o->t], F >> 1 & 1); break;

	case I_and_rr: R[o->d] = setnz(R[o->d] & R[o->s]); break;
	case I_or_rr: R[o->d] = setnz(R[o->d] | R[o->s]); break;
	case I_xor_rr: R[o->d] = setnz(R[o->d] ^ R[o->s]); break;
	case I_not_rr: R[o->d] = setnz(~R[o->s]); break;
	case I_and_rrr: R[o->r] = setnz(R[o->s] & R[o->t]); break;
	case I_or_rrr: R[o->r] = setnz(R[o->s] | R[o->t]); break;
	case I_xor_rrr: R[o->r] = setnz(R[o->s] ^ R[o->t]); break;
	case I_bic_rrr: R[o->r] = setnz(R[o->s] & ~R[o->t]); break;
	case I_and_bit_rrr: R[o->r] = setnz(R[o->s] & 1u << (R[o->t] & 31)); break;
	case I_and_invbit_rrr: R[o->r] = setnz(R[o->s] & ~(1u << (R[o->t] & 31))); break;
	case I_or_bit_rrr: R[o->r] = setnz(R[o->s] | 1u << (R[o->t] & 31)); break;
	case I_xor_bit_rrr: R[o->r] = setnz(R[o->s] ^ 1u << (R[o->t] & 31)); break;
	case I_and_invbit: R[o->r] = setnz(R[o->r] & o->B); break;
	case I_or_bit: R[o->r] = setnz(R[o->r] | o->B); break;
	case I_xor_bit: R[o->r] = setnz(R[o->r] ^ o->B); break;
	case I_and_modimm_rri: case I_and_nmodimm_rri: R[o->r] = setnz(R[o->s] & o->n); break;
	case I_or_modimm_rri: R[o->r] = setnz(R[o->s] | o->n); break;
	case I_xor_modimm_rri: R[o->r] = setnz(R[o->s] ^ o->n); break;
	case I_mul_rr: R[o->d] = setnz(R[o->d] * R[o->s]); break;
	case I_mul_rrr: R[o->r] = setnz(R[o->s] * R[o->t]); break;
	case I_mul_modimm_rri: R[o->r] = setnz(R[o->s] * o->n); break;
	case I_ext_b0_u: R[o->d] = setnz(R[o->s] & 0xFF); break;
	case I_ext_b0_s: R[o->d] = setnz((u32)(s32)(signed char)R[o->s]); break;
	case I_ext_l_u: R[o->d] = setnz(R[o->s] & 0xFFFF); break;
	case I_ext_l_s: R[o->d] = setnz((u32)(s32)(short)R[o->s]); break;
	case I_clz_rr: v = R[o->s]; R[o->r] = setnz(v ? (u32)__builtin_clz(v) : 32); break;
	case I_cls_rr: v = R[o->s]; v = v >> 31 ? ~v : v; R[o->r] = setnz(v ? (u32)__builtin_clz(v) : 32); break;
	case I_sgn_rr: v = R[o->s]; R[o->r] = setnz(!v ? 0 : v >> 31 ? 0xFFFFFFFFu : 1); break;
	case I_rev8_rr: R[o->r] = setnz(__builtin_bswap32(R[o->s])); break;
	case I_rev16_rr: v = R[o->s]; R[o->r] = setnz((v & 0x00FF00FF) << 8 | (v >> 8 & 0x00FF00FF)); break;
	case I_revs_rr: v = R[o->s]; R[o->r] = setnz((u32)(s32)(short)((v & 0xFF) << 8 | (v >> 8 & 0xFF))); break;
	case I_uextra_rrii: R[o->r] = setnz(uextra(R[o->s], o->n, o->m)); break;
	case I_sextra_rrii: R[o->r] = setnz(sextra(R[o->s], o->n, o->m)); break;
	case I_insert_rrii: R[o->r] = setnz(insert(R[o->r], R[o->s], o->n, o->m)); break;
	case I_uextra_rrriirii: v = R[o->t]; R[o->r] = setnz(uextra(R[o->s], v >> 8 & 31, v & 31)); break;
	case I_sextra_rrriirii: v = R[o->t]; R[o->r] = setnz(sextra(R[o->s], v >> 8 & 31, v & 31)); break;
	case I_insert_rrriirii: v = R[o->t]; R[o->r] = setnz(insert(R[o->r], R[o->s], v >> 8 & 31, v & 31)); break;
	case I_abs_rr: v = R[o->s]; R[o->r] = v == 0x80000000u ? 0x7FFFFFFFu : v >> 31 ? 0u - v : v; break;
	case I_negs_rr: v = R[o->s]; R[o->r] = v == 0x80000000u ? 0x7FFFFFFFu : 0u - v; break;
	case I_smin_rrr: a = R[o->s]; v = R[o->t]; R[o->r] = S32(a) < S32(v) ? a : v; break;
	case I_smax_rrr: a = R[o->s]; v = R[o->t]; R[o->r] = S32(a) > S32(v) ? a : v; break;
	case I_umin_rrr: a = R[o->s]; v = R[o->t]; R[o->r] = a < v ? a : v; break;
	case I_umax_rrr: a = R[o->s]; v = R[o->t]; R[o->r] = a > v ? a : v; break;
	case I_popcnt_rr: break;                /* this chip counts nothing */

	case I_lsl_rri: R[o->d] = o->n < 32 ? R[o->s] << o->n : 0; break;       /* leaves the flags */
#define SHIFTS(k, K) \
	case I_##k##_rr: R[o->d] = shift32(K, R[o->d], R[o->s] & 0xFF, 1); break; \
	case I_##k##_rrr: R[o->r] = shift32(K, R[o->s], R[o->t] & 0xFF, 1); break; \
	case I_##k##_rri_l: R[o->r] = shift32(K, R[o->s], o->n, 1); break; \
	case I_##k##_pair_i: shift_pair(K, o->r, o->n); break; \
	case I_##k##_pair_r: shift_pair(K, o->r, R[o->s] & 0xFF); break;
	SHIFTS(lsl, LSL) SHIFTS(lsr, LSR) SHIFTS(asr, ASR) SHIFTS(shl3, SHL3)
	case I_lsr_rri: R[o->d] = shift32(LSR, R[o->s], o->n, 1); break;
	case I_asr_rri: R[o->d] = shift32(ASR, R[o->s], o->n, 1); break;
	case I_shl3_rri: R[o->d] = shift32(SHL3, R[o->s], o->n, 1); break;
	case I_ror_rri: case I_ror_rrr:
		c = (o->op == I_ror_rri ? o->n : R[o->t]) & 31;
		v = R[o->s];
		R[o->r] = setnz(c ? v >> c | v << (32 - c) : v);
		break;
	case I_cycc_rri: R[o->r] = rorc(R[o->s], o->n); break;
	case I_cycc_rrr: R[o->r] = rorc(R[o->s], R[o->t] & 0xFF); break;
	case I_lsr_s_rpi: R[o->r] = pair_right(o->s, o->n, 1); break;
	case I_lsr_s_rpr: R[o->r] = pair_right(o->s, R[o->t] & 0xFF, 1); break;
	case I_lsr_u_rpi: R[o->r] = pair_right(o->s, o->n, 0); break;
	case I_lsr_u_rpr: R[o->r] = pair_right(o->s, R[o->t] & 0xFF, 0); break;

	case I_div_u_rrr: R[o->r] = divide(R[o->s], R[o->t], 0); break;
	case I_div_s_rrr: R[o->r] = divide(R[o->s], R[o->t], 1); break;
	case I_div_u_ppr: divide_pair(o->r, o->s, R[o->t], 0); break;
	case I_div_s_ppr: divide_pair(o->r, o->s, R[o->t], 1); break;
#define MULU ((u64)R[o->s] * R[o->t])
#define MULS ((u64)((s64)S32(R[o->s]) * S32(R[o->t])))
	case I_mul_u_prr: mac(o->r, MULU, 0); break;
	case I_mul_s_prr: mac(o->r, MULS, 0); break;
	case I_madd_u_prr: mac(o->r, MULU, 1); break;
	case I_madd_s_prr: mac(o->r, MULS, 1); break;
	case I_msub_u_prr: mac(o->r, MULU, -1); break;
	case I_msub_s_prr: mac(o->r, MULS, -1); break;
#define MEM2(name, acc) \
	case I_##name##_mem2_hw_i_s: case I_##name##_mem2_hw_i_u: case I_##name##_mem2_ww_i_s: case I_##name##_mem2_ww_i_u: \
	case I_##name##_mem2_hw_rh_s: case I_##name##_mem2_hw_rh_u: case I_##name##_mem2_ww_rh_s: case I_##name##_mem2_ww_rh_u: { \
		int word = o->op == I_##name##_mem2_ww_i_s || o->op == I_##name##_mem2_ww_i_u || o->op == I_##name##_mem2_ww_rh_s || o->op == I_##name##_mem2_ww_rh_u; \
		int sgn = o->op == I_##name##_mem2_hw_i_s || o->op == I_##name##_mem2_ww_i_s || o->op == I_##name##_mem2_hw_rh_s || o->op == I_##name##_mem2_ww_rh_s; \
		int byreg = o->op == I_##name##_mem2_hw_rh_s || o->op == I_##name##_mem2_hw_rh_u || o->op == I_##name##_mem2_ww_rh_s || o->op == I_##name##_mem2_ww_rh_u; \
		mem2(o, word, sgn, byreg, acc); break; }
	{
		extern void mem2(const Insn *, int, int, int, int);
		MEM2(mul, 0) MEM2(madd, 1) MEM2(msub, -1)
	}

	case I_sub_f_rrr: R[o->r] = fp2('-', R[o->s], R[o->t]); break;
	case I_add_f_rrr: R[o->r] = fp2('+', R[o->s], R[o->t]); break;
	case I_mul_f_rrr: R[o->r] = fp2('*', R[o->s], R[o->t]); break;
	case I_div_f_rrr: R[o->r] = fp2('/', R[o->s], R[o->t]); break;
	case I_madd_f_rrr: R[o->r] = fp2('+', R[o->r], fp2('*', R[o->s], R[o->t])); break;
	case I_msub_f_rrr: R[o->r] = fp2('-', R[o->r], fp2('*', R[o->s], R[o->t])); break;
	case I_fcmp_rr: F = fcmp(R[o->r], R[o->s]); break;
	case I_fmin_rrr: R[o->r] = fminmax(R[o->s], R[o->t], 0); break;
	case I_fmax_rrr: R[o->r] = fminmax(R[o->s], R[o->t], 1); break;
	case I_itof_rr: R[o->r] = fromf((float)S32(R[o->s])); break;
	case I_utof_rr: R[o->r] = fromf((float)R[o->s]); break;
#define ROUNDS(m, k) \
	case I_ftoi_##m##_rr: R[o->r] = ftoint(R[o->s], k, 1); break; \
	case I_ftou_##m##_rr: R[o->r] = ftoint(R[o->s], k, 0); break; \
	case I_ftof_##m##_rr: R[o->r] = ftof(R[o->s], k); break;
	ROUNDS(even, 0) ROUNDS(trunc, 1) ROUNDS(ceil, 2) ROUNDS(floor, 3)

	/* loads and stores: value register, address, size, sign, and the base register with its new value */
#define LD(id, dst, addr, n_, sgn) case id: v = mem_read(addr, n_); R[dst] = sgn ? (n_ == 1 ? (u32)(s32)(signed char)v : (u32)(s32)(short)v) : v; break;
#define LDU(id, dst, base, addr, next, n_, sgn) case id: a = R[base]; { u32 at_ = (addr), nx_ = (next); v = mem_read(at_, n_); R[base] = nx_; \
		R[dst] = sgn ? (n_ == 1 ? (u32)(s32)(signed char)v : (u32)(s32)(short)v) : v; } break;
#define ST(id, val, addr, n_) case id: mem_write(addr, val, n_); break;
#define STU(id, val, base, addr, next, n_) case id: a = R[base]; { u32 at_ = (addr), nx_ = (next); mem_write(at_, val, n_); R[base] = nx_; } break;
#define LOADS(x, n_, sh, sgn) \
	LD(I_ld_##x##_l, o->r, R[o->s] + o->n, n_, sgn) LD(I_ld_##x##_sp_l, o->r, cpu.sp + o->n, n_, sgn) \
	LD(I_ld_##x##_idx, o->r, R[o->s] + R[o->t], n_, sgn) \
	LDU(I_ld_##x##_pre, o->r, o->s, a + o->n, a + o->n, n_, sgn) LDU(I_ld_##x##_prer, o->r, o->s, a + R[o->t], a + R[o->t], n_, sgn) \
	LDU(I_ld_##x##_pin_l, o->r, o->s, a, a + o->n, n_, sgn) LDU(I_ld_##x##_pi_l, o->r, o->s, a, a + R[o->t], n_, sgn)
	LOADS(bu, 1, 0, 0) LOADS(bs, 1, 0, 1) LOADS(hu, 2, 1, 0) LOADS(hs, 2, 1, 1) LOADS(w, 4, 2, 0)
	LD(I_ld_hu_idxs, o->r, R[o->s] + (R[o->t] << 1), 2, 0) LD(I_ld_hs_idxs, o->r, R[o->s] + (R[o->t] << 1), 2, 1)
	LD(I_ld_w_idxs, o->r, R[o->s] + (R[o->t] << 2), 4, 0) LD(I_ld_w_sp, o->r, cpu.sp + o->n, 4, 0)
	LD(I_ld_w_npc, o->r, ((pc + 7) & ~3u) + o->n, 4, 0) LD(I_ld_w_npc_r, o->r, ((pc + 7) & ~3u) + R[o->s], 4, 0)
#define SMALL(x, y_, n_) \
	LD(I_ld_##x, o->d, R[o->b] + o->n, n_, 0) LDU(I_ld_##x##_pi, o->d, o->b, a, a + R[o->i], n_, 0) \
	LDU(I_ld_##x##_pin, o->d, o->b, a, a + o->n, n_, 0) ST(I_st_##y_, R[o->d], R[o->b] + o->n, n_) \
	STU(I_st_##y_##_pi, R[o->d], o->b, a, a + R[o->i], n_) STU(I_st_##y_##_pin, R[o->d], o->b, a, a + o->n, n_)
	SMALL(bu, b, 1) SMALL(hu, h, 2) SMALL(w, w, 4)
#define STORES(x, n_, sh) \
	ST(I_st_##x##_l, R[o->s] >> sh, R[o->r] + o->n, n_) ST(I_st_##x##_idx, R[o->t] >> sh, R[o->r] + R[o->s], n_) \
	STU(I_st_##x##_pre, R[o->s] >> sh, o->r, a + o->n, a + o->n, n_) STU(I_st_##x##_prer, R[o->t] >> sh, o->r, a + R[o->s], a + R[o->s], n_) \
	STU(I_st_##x##_pin_l, R[o->s] >> sh, o->r, a, a + o->n, n_) STU(I_st_##x##_pi_l, R[o->t] >> sh, o->r, a, a + R[o->s], n_)
	STORES(b, 1, 0) STORES(h, 2, 0) STORES(w, 4, 0) STORES(h_hi, 2, 16)
	ST(I_st_b_sp_l, R[o->r], cpu.sp + o->n, 1) ST(I_st_h_sp_l, R[o->r], cpu.sp + o->n, 2)
	ST(I_st_w_sp_l, R[o->r], cpu.sp + o->n, 4) ST(I_st_w_sp, R[o->r], cpu.sp + o->n, 4)
	ST(I_st_h_idxs, R[o->t], R[o->r] + (R[o->s] << 1), 2) ST(I_st_h_hi_idxs, R[o->t] >> 16, R[o->r] + (R[o->s] << 1), 2)
	ST(I_st_w_idxs, R[o->t], R[o->r] + (R[o->s] << 2), 4) ST(I_st_w_modimm, o->m, R[o->r] + o->n, 4)
#define LDD(id, addr) case id: a = (addr); v = mem_read(a, 4); a = mem_read(a + 4, 4); R[o->r] = v; R[o->r + 1] = a; break;
#define STD(id, val, addr) case id: a = (addr); v = R[(val) + 1]; mem_write(a, R[val], 4); mem_write(a + 4, v, 4); break;
	LDD(I_ld_d_l, R[o->s] + o->n) LDD(I_ld_d_sp_l, cpu.sp + o->n) LDD(I_ld_d_idx, R[o->s] + R[o->t])
	LDD(I_ld_d_idxs, R[o->s] + (R[o->t] << 3))
	STD(I_st_d_l, o->s, R[o->r] + o->n) STD(I_st_d_sp_l, o->r, cpu.sp + o->n) STD(I_st_d_idx, o->t, R[o->r] + R[o->s])
	STD(I_st_d_idxs, o->t, R[o->r] + (R[o->s] << 3))
#define LDDU(id, addr, next) case id: a = R[o->s]; { u32 at_ = (addr), nx_ = (next), lo = mem_read(at_, 4), hi = mem_read(at_ + 4, 4); \
		R[o->s] = nx_; R[o->r] = lo; R[o->r + 1] = hi; } break;
	/* the odd register of a stored pair is read after the base register was updated */
#define STDU(id, val, addr, next) case id: a = R[o->r]; { u32 at_ = (addr), nx_ = (next), lo = R[val]; R[o->r] = nx_; \
		mem_write(at_, lo, 4); mem_write(at_ + 4, R[(val) + 1], 4); } break;
	LDDU(I_ld_d_pre, a + o->n, a + o->n) LDDU(I_ld_d_prer, a + R[o->t], a + R[o->t]) LDDU(I_ld_d_pin_l, a, a + o->n) LDDU(I_ld_d_pi_l, a, a + R[o->t])
	STDU(I_st_d_pre, o->s, a + o->n, a + o->n) STDU(I_st_d_prer, o->t, a + R[o->s], a + R[o->s]) STDU(I_st_d_pin_l, o->s, a, a + o->n) STDU(I_st_d_pi_l, o->t, a, a + R[o->s])

#define RMW(id, e) case id: a = R[o->r] + o->n; v = mem_read(a, 4); mem_write(a, (e), 4); break;
	RMW(I_rmw_or_r, v | R[o->s]) RMW(I_rmw_xor_r, v ^ R[o->s]) RMW(I_rmw_and_r, v & R[o->s]) RMW(I_rmw_and_invr, v & ~R[o->s])
	RMW(I_rmw_add_r, v + R[o->s]) RMW(I_rmw_sub_r, v - R[o->s])
	RMW(I_rmw_or_bitr, v | 1u << (R[o->s] & 31)) RMW(I_rmw_xor_bitr, v ^ 1u << (R[o->s] & 31))
	RMW(I_rmw_and_bitr, v & 1u << (R[o->s] & 31)) RMW(I_rmw_and_invbitr, v & ~(1u << (R[o->s] & 31)))
	RMW(I_rmw_or_modimm, v | o->m) RMW(I_rmw_xor_modimm, v ^ o->m) RMW(I_rmw_and_modimm, v & o->m) RMW(I_rmw_and_nmodimm, v & o->m)
	RMW(I_rmw_add_modimm, v + o->m) RMW(I_rmw_add_s12, v + o->m)
	RMW(I_rmw_lsl_i, shift32(LSL, v, o->m, 0)) RMW(I_rmw_lsr_i, shift32(LSR, v, o->m, 0)) RMW(I_rmw_asr_i, shift32(ASR, v, o->m, 0))
	RMW(I_rmw_shl3_i, shift32(SHL3, v, o->m, 0))
	RMW(I_rmw_lsl_r, shift32(LSL, v, R[o->s] & 0xFF, 0)) RMW(I_rmw_lsr_r, shift32(LSR, v, R[o->s] & 0xFF, 0))
	RMW(I_rmw_asr_r, shift32(ASR, v, R[o->s] & 0xFF, 0)) RMW(I_rmw_shl3_r, shift32(SHL3, v, R[o->s] & 0xFF, 0))
	case I_testset_b: a = R[o->x]; v = mem_read(a, 1); mem_write(a, 0xFF, 1); F = v & 15; break;

	case I_push_rets: push(0, 1); break;
	case I_push_rl: push(rlist(o->l), 0); break;
	case I_push_rets_rl: push(rlist(o->l), 1); break;
	case I_push_rmask: push(o->m & 0xFFFF, 0); break;
	case I_push_rmask_c: push((o->m | o->n) & 0xFFFF, 0); break;
	case I_push_rets_rmask: case I_push_rets_rmask_c: push((o->m | o->n) & 0xFFFF, 1); break;
	case I_pop_pc: cpu.pc = pop(0, 1) & ~1u; break;
	case I_pop_rl: pop(rlist(o->l), 0); break;
	case I_pop_rets_rl: cpu.rets = pop(rlist(o->l), 1) & 0x07FFFFFE; break;
	case I_pop_pc_rl: cpu.pc = pop(rlist(o->l), 1) & ~1u; break;
	case I_pop_rmask: pop(o->n & 0xFFFF, 0); break;
	case I_pop_rets_rmask: cpu.rets = pop(o->n & 0xFFFF, 1) & 0x07FFFFFE; break;
	case I_pop_pc_rmask: cpu.pc = pop(o->n & 0xFFFF, 1) & ~1u; break;
	case I_push_srl: case I_push_srmask: case I_push_srmask_c: {
		u32 m = (o->op == I_push_srmask_c ? o->n : o->m) & 0xFFFF, sp = cpu.sp, vals[16];
		int n = 0;
		for (int k = 0; k < 16; k++)
			if (m >> k & 1)
				vals[n++] = k == 14 ? sp : k == 15 ? pc : get_sr(k);
		cpu.sp = sp - 4 * n;
		for (int k = 0; k < n; k++)
			mem_write(cpu.sp + 4 * k, vals[k], 4);
		break;
	}
	case I_pop_srl: case I_pop_srmask: {
		u32 m = (o->op == I_pop_srl ? o->m : o->n) & 0xFFFF;
		a = cpu.sp;
		cpu.sp = a + 4 * bitcount(m);
		for (int k = 0; k < 16; k++)
			if (m >> k & 1) {
				v = mem_read(a, 4);
				a += 4;
				if (k == 15)
					cpu.pc = v & ~1u;
				else
					set_sr(k, v);
			}
		break;
	}
	case I_ldm_post1: list_mem(o, 0, 0, 0); break;
	case I_ldm_post2: list_mem(o, 0, 1, 0); break;
	case I_stm_post1: list_mem(o, 1, 0, 0); break;
	case I_stm_post2: list_mem(o, 1, 1, 0); break;
	case I_ldm_pre1: list_mem(o, 0, 0, 1); break;
	case I_ldm_pre2: list_mem(o, 0, 1, 1); break;
	case I_stm_pre1: list_mem(o, 1, 0, 1); break;
	case I_stm_pre2: list_mem(o, 1, 1, 1); break;
	case I_add_sp_i: case I_add_sp_i_l: cpu.sp += o->n; break;
	case I_add_r_sp_i: case I_add_r_sp_i_l: R[o->r] = cpu.sp + o->n; break;

	case I_mov_r_sr: R[o->r] = o->s == 15 ? pc : get_sr(o->s); break;
	case I_mov_sr_r: set_sr(o->s, R[o->r]); break;
	case I_li_sr_u32: set_sr(o->s, o->n); break;
	case I_mov_sp_usp: cpu.sp = cpu.sr[12]; break;
	case I_mov_sp_ssp: cpu.sp = cpu.sr[13]; break;
	case I_mov_usp_sp: cpu.sr[12] = cpu.sp; break;
	case I_mov_ssp_sp: cpu.sr[13] = cpu.sp; break;
	case I_cli_r: R[o->x] = cpu.icfg;       /* fallthrough */
	case I_cli: cpu.icfg &= ~0x200u; break;
	case I_sti: cpu.icfg |= 0x200; break;
	case I_sti_r: cpu.icfg = (cpu.icfg & ~0x200u) | (R[o->x] & 0x200); break;

	case I_goto_s: case I_goto_l: cpu.pc = end + o->n; break;
	case I_goto_r: cpu.pc = R[o->x]; break;
	case I_call_s: case I_call_l: case I_call_xl: cpu.rets = end; cpu.pc = end + o->n; break;
	case I_call_r: a = R[o->x]; cpu.rets = end; cpu.pc = a; break;
	case I_rts: cpu.pc = cpu.rets; break;
	case I_beqz: if (!R[o->r]) cpu.pc = end + o->n; break;
	case I_bnez: if (R[o->r]) cpu.pc = end + o->n; break;
	case I_dbnz_r: if (--R[o->r]) cpu.pc = end + o->n; break;
	case I_tbb: cpu.pc = end + 2 * mem_read(end + R[o->x], 1); break;
	case I_tbh: cpu.pc = end + 2 * mem_read(end + R[o->x], 2); break;
#define BC(c_, e) case I_bc_##c_: if (e) cpu.pc = end + o->n; break;
#define fN (F >> 3 & 1)
#define fZ (F >> 2 & 1)
#define fC (F >> 1 & 1)
#define fV (F & 1)
	BC(eq, fZ) BC(ne, !fZ) BC(cs, fC) BC(cc, !fC) BC(hi, fC && !fZ) BC(ls, !fC || fZ) BC(ge, fN == fV) BC(lt, fN != fV)
	BC(gt, !fZ && fN == fV) BC(le, fZ || fN != fV)
	default:
		c = condition(o);
		if (c < 0)
			goto unknown;
		if (c)
			cpu.pc = end + (o->op == I_beq_and_ri || o->op == I_bne_and_ri ? o->m : o->n);
		break;
	unknown:
		cpu.pc = pc;
		cpu_stop("an instruction the emulator does not know", pc, kIsaName[o->op]);
	}
}

void mem2(const Insn *o, int word, int sgn, int byreg, int acc)
{
	int second = byreg ? o->u : o->t;
	u32 a = mem_read(R[o->s], word ? 4 : 2), b = mem_read(R[second], 4);
	u32 ia = byreg ? (u32)(s32)(short)(R[o->t] >> 16) : o->n, ib = byreg ? (u32)(s32)(short)R[o->t] : o->m;
	u32 na = R[o->s] + ia, nb = R[second] + ib, lo = R[o->r], hi = R[o->r + 1];
	u64 p;
	if (sgn && !word)
		a = (u32)(s32)(short)a;
	p = sgn ? (u64)((s64)S32(a) * S32(b)) : (u64)a * b;
	R[second] = nb;
	R[o->s] = na;
	R[o->r] = lo;                           /* the accumulator as it was, also when it is a pointer */
	R[o->r + 1] = hi;
	mac(o->r, p, acc);
}

#define NO_REGISTER 0x10000u
/* where the plain form of a parallel twin puts its result: a mask of registers, NO_REGISTER for none, 0 when not known */
static u32 dest(const Insn *o)
{
	switch (o->op) {
	case I_mov_rr: return 1u << o->x;
	case I_fcmp_rr: case I_popcnt_rr: case I_mov_sr_r:
	case I_mov_sp_ssp: case I_mov_sp_usp: case I_mov_ssp_sp: case I_mov_usp_sp: return NO_REGISTER;
	case I_li_zero_pair: return 3u << o->p;
	case I_mov_pair: return 3u << o->d;
	case I_add_rrr: case I_add_rr: case I_add_rri: case I_sub_rrr: case I_and_rr: case I_or_rr: case I_xor_rr: case I_not_rr:
	case I_mul_rr: case I_ext_b0_u: case I_ext_b0_s: case I_ext_l_u: case I_ext_l_s: case I_lsl_rri: case I_lsr_rri:
	case I_asr_rri: case I_shl3_rri: case I_lsl_rr: case I_lsr_rr: case I_asr_rr: case I_shl3_rr:
		return 1u << o->d;
	case I_mul_u_prr: case I_mul_s_prr: case I_madd_u_prr: case I_madd_s_prr: case I_msub_u_prr: case I_msub_s_prr:
	case I_div_u_ppr: case I_div_s_ppr: case I_lsl_pair_i: case I_lsr_pair_i: case I_asr_pair_i: case I_shl3_pair_i:
	case I_lsl_pair_r: case I_lsr_pair_r: case I_asr_pair_r: case I_shl3_pair_r:
		return 3u << o->r;
	case I_li_half: case I_mov_half: case I_li_byte: return 0;   /* half a register: not done */
	default: return 1u << o->r;
	}
}

/* `A #` then B: both read the registers as they were; where both write one, A's result stays, and the flags are A's */
static void exec_pair(const Insn *o)
{
	u32 pc = cpu.pc, old[16], got[16], flags = F, next, d = dest(o);
	Insn a = *o;                            /* decoding the second may empty the pool */
	const Insn *b = cpu_decode(pc + a.size);
	if (!b || !d) {
		cpu_stop("a parallel pair the emulator does not know", pc, kIsaName[a.op]);
		return;
	}
	memcpy(old, R, sizeof old);
	cpu.pc = pc + a.size;
	exec(b);
	next = cpu.pc;
	memcpy(got, R, sizeof got);
	memcpy(R, old, sizeof old);
	F = flags;
	cpu.pc = pc;
	exec(&a);
	for (int r = 0; r < 16; r++)
		if (!(d >> r & 1))
			R[r] = got[r];
	if (!cpu_stopped)
		cpu.pc = next;
}

static void skip(u32 n)
{
	while (n--) {
		const Insn *o = cpu_decode(cpu.pc);
		if (!o) {
			cpu_stop("no instruction decodes here", cpu.pc, "");
			return;
		}
		int pair = o->pair;
		cpu.pc += o->size;
		if (pair && (o = cpu_decode(cpu.pc)))
			cpu.pc += o->size;
	}
}

static void check_then(void)
{
	if (cpu.then < 0)
		return;
	if (cpu.then > 0) {
		if (cpu.pc != cpu.seq)
			cpu_stop("a jump out of an if block", cpu.pc, "");
		return;
	}
	u32 e = cpu.els;
	cpu.then = -1;
	if (cpu.pc == cpu.seq)                  /* else a goto or a return at the end has left the block */
		skip(e);
}

void cpu_step(void)
{
	const Insn *o = cpu_decode(cpu.pc);
	if (!o) {
		cpu_stop("no instruction decodes here", cpu.pc, "");
		return;
	}
	if (cpu.then < 0 && !o->pair && !o->block && o->op != I_rep && o->op != I_rep_i) {
		exec(o);
		cpu.steps++;
		return;
	}
	if (cpu.then > 0)
		cpu.then--;
	cpu.steps++;
	if (o->op == I_rep || o->op == I_rep_i) {
		u32 count, body, start = cpu.pc + o->size;
		if (o->op == I_rep) {                   /* at most 32 runs at a time; code loops back while some are left */
			count = R[o->r] < 32 ? R[o->r] : 32;
			body = o->n;
			R[o->r] -= count;
		} else {
			count = o->n;
			body = o->B;
		}
		while (count-- && !cpu_stopped) {
			cpu.pc = start;
			while (cpu.pc != start + body && !cpu_stopped) {
				cpu_step();
				if (cpu.pc - start > body)
					cpu_stop("a jump out of a rep body", cpu.pc, "");
			}
		}
		cpu.pc = cpu.seq = start + body;
		check_then();
		return;
	}
	if (o->block) {
		int c = condition(o);
		if (c < 0) {
			cpu_stop("an instruction the emulator does not know", cpu.pc, kIsaName[o->op]);
			return;
		}
		u32 t = o->T, e = o->e;
		cpu.pc += o->size;
		cpu.seq = cpu.pc;
		if (c) {
			cpu.then = t;
			cpu.els = e;
		} else
			skip(t);
		check_then();
		return;
	}
	if (o->pair) {
		u32 pc = cpu.pc, size = o->size;
		const Insn *b = cpu_decode(pc + size);
		cpu.seq = pc + size + (b ? b->size : 0);
		exec_pair(cpu_decode(pc));
	} else {
		cpu.seq = cpu.pc + o->size;
		exec(o);
	}
	check_then();
}

void cpu_reset(void)
{
	memset(&cpu, 0, sizeof cpu);
	cpu.pc = FLASH_BASE + 0x100;
	cpu.icfg = 0x02050500;
	cpu.then = -1;
	cpu_stopped = 0;
	drop_all();
}

/* for the tests: one instruction given as bytes, on the registers in cpu */
int cpu_test(const u8 *code, int n)
{
	Insn o;
	if (!decode_bytes(code, n, &o))
		return -1;
	if (o.block)
		return condition(&o);
	exec(&o);
	return o.size;
}

const char *cpu_name(const u8 *code, int n)
{
	Insn o;
	return decode_bytes(code, n, &o) ? kIsaName[o.op] : "";
}
