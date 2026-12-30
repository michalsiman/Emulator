/* The radio around the processor: the AC695N's registers the firmware uses, the display, the two flash chips, the keys
 * and stand-ins for the parts that cannot be here (the BK4819's radio, Bluetooth, the UART's other end).
 *
 * The model follows emu/boot_chain.py and emu/uv5r_emu.py of Open UV-5R Mini (MegaTheLEGEND and contributors; MIT with
 * the Commons Clause and a credit condition, see LICENSE.md). Functions of the firmware that drive such parts are
 * replaced by name: the page looks their addresses up in the build's symbols and gives them to emu_hook(). */
#include "cpu.h"
#include <string.h>

#define EXPORT __attribute__((visibility("default"), used))

static u8 nor[0x100000];                        /* the internal flash as stored, encrypted */
static u8 ext[0x200000];                        /* the external flash */
static u32 sfr[0x20000 / 4], sfr2[0x10000 / 4]; /* 0x1E0000.., 0x100000.. */
static u8 p33[0x10000];
static u8 p33_seq[3];
static int p33_n;
static u32 lock_bit;

/* what the page sees */
static char message[256];
static int phase;                               /* 0 the core, 1 the system */
static int idle_looks;                          /* times the firmware asked an empty cable for bytes */
static int looks_left = -1;
static int restart, power_lost;
static u32 bad_writes;
static u32 nor_writes, ext_writes;              /* so the page knows when to keep them */
static int bt_on;

/* time */
static int timed;                               /* 0: each look at the clock is a millisecond (as boot_chain.py) */
static u32 clock_ms, clock_part;                /* thousandths of clock_ms */
static u64 clock_steps;
#define STEPS_PER_MS 48000u
static u32 steps_per_ms = STEPS_PER_MS, wire_steps = STEPS_PER_MS;      /* now, and while an app reads the wire */
#define LOOK_COST    2000u                      /* a look costs that many instructions, so waiting loops end soon */

/* inputs */
static int key_now = -1, key_hold, key_up, ptt, rx_on, battery = -1, power_off_switch;
static u32 bk[128];
static u32 seed = 1;

/* what the processor's own sound output plays: a tone replaces the one before it */
static struct { u32 at, hz, hz2, ms; } tone[64];
static u32 tones;

static void play(u32 hz, u32 hz2, u32 ms)
{
	if (tones < 64) {
		tone[tones].at = clock_ms;
		tone[tones].hz = hz & 0xFFFF;
		tone[tones].hz2 = hz2 & 0xFFFF;
		tone[tones++].ms = ms & 0xFFFF;
	}
}

/* display */
#define LCD_N 162
static u16 lcd[LCD_N][LCD_N];
static int lcd_dc, lcd_cmd, lcd_args, lcd_x, lcd_y, lcd_x0, lcd_y0, lcd_x1 = LCD_N - 1, lcd_y1 = LCD_N - 1, lcd_hi = -1;
static u8 lcd_arg[4];
static u32 lcd_frames;

/* external flash seen from SPI */
static u8 spi_cmd[4];
static int spi_n, spi_id;
static u32 spi_addr;
static int spi_reading;

/* cable */
static u8 uart_in[4096], uart_out[8192];
static u32 uart_r, uart_w, uart_o;

EXPORT u8 *emu_nor(void) { return nor; }
EXPORT u8 *emu_ext(void) { return ext; }
EXPORT u8 *emu_ram(void) { return ram; }
EXPORT u16 *emu_lcd(void) { return &lcd[0][0]; }
EXPORT u32 emu_lcd_frames(void) { return lcd_frames; }
EXPORT char *emu_message(void) { return message; }

/* ---- the internal flash and its window ---- */

static void crypt32(u32 at, u8 *b)              /* 32 stored bytes at flash address `at`, both ways */
{
	u16 key = 0xB50F ^ (((at - APP_AT) >> 2) & 0xFFFF);
	for (int k = 0; k < 32; k++) {
		b[k] ^= key & 0xFF;
		key = (key << 1) ^ (key & 0x8000 ? 0x1021 : 0);
	}
}

static void window(u32 at, u32 n)               /* the window shows the stored bytes again */
{
	u32 a = at & ~31u, e = (at + n + 31) & ~31u;
	for (; a < e; a += 32)
		if (a >= APP_AT && a + 32 <= APP_END) {
			memcpy(xip + (a - APP_AT), nor + a, 32);
			crypt32(a, xip + (a - APP_AT));
		}
}

/* ---- the display: commands and RGB565 pixels, D/C from PR1 ---- */

static void lcd_byte(u8 b)
{
	if (!lcd_dc) {
		lcd_cmd = b;
		lcd_args = 0;
		if (b == 0x2C) {
			lcd_x = lcd_x0;
			lcd_y = lcd_y0;
			lcd_hi = -1;
			lcd_frames++;
		}
		return;
	}
	if (lcd_cmd == 0x2C) {
		if (lcd_hi < 0) {
			lcd_hi = b;
			return;
		}
		if (lcd_y >= 0 && lcd_y < LCD_N && lcd_x >= 0 && lcd_x < LCD_N)
			lcd[lcd_y][lcd_x] = (u16)(lcd_hi << 8 | b);
		lcd_hi = -1;
		if (++lcd_x > lcd_x1) {
			lcd_x = lcd_x0;
			lcd_y++;
		}
		return;
	}
	if (lcd_args < 4)
		lcd_arg[lcd_args] = b;
	if (++lcd_args != 4)
		return;
	int p = lcd_arg[0] << 8 | lcd_arg[1], q = lcd_arg[2] << 8 | lcd_arg[3];
	if (lcd_cmd == 0x2A) {
		lcd_x0 = p;
		lcd_x1 = q;
	} else if (lcd_cmd == 0x2B) {
		lcd_y0 = p;
		lcd_y1 = q;
	}
}

/* ---- the AES-128 block (FIPS-197) ---- */

static u8 sbox[256];
static u32 aes_key[4], aes_in[4];               /* the last four words written to each */

static u8 twice(u8 a) { return a << 1 ^ (a & 128 ? 0x1B : 0); }

static void aes(void)
{
	u8 k[176], s[16], t[16], round = 1;
	if (!sbox[0]) {
		u8 p = 1, q = 1;
		do {
			p ^= twice(p);
			q ^= q << 1;
			q ^= q << 2;
			q ^= q << 4;
			if (q & 128)
				q ^= 9;
			sbox[p] = q ^ (u8)(q << 1 | q >> 7) ^ (u8)(q << 2 | q >> 6) ^ (u8)(q << 3 | q >> 5) ^ (u8)(q << 4 | q >> 4) ^ 0x63;
		} while (p != 1);
		sbox[0] = 0x63;
	}
	for (int i = 0; i < 16; i++) {
		k[i] = aes_key[i >> 2] >> 8 * (i & 3);
		s[i] = (u8)(aes_in[i >> 2] >> 8 * (i & 3)) ^ k[i];
	}
	for (int i = 16; i < 176; i += 4) {
		u8 w[4] = {k[i - 4], k[i - 3], k[i - 2], k[i - 1]};
		if (i % 16 == 0) {
			u8 f = w[0];
			w[0] = sbox[w[1]] ^ round;
			w[1] = sbox[w[2]];
			w[2] = sbox[w[3]];
			w[3] = sbox[f];
			round = twice(round);
		}
		for (int j = 0; j < 4; j++)
			k[i + j] = k[i - 16 + j] ^ w[j];
	}
	for (int n = 1; n <= 10; n++) {
		for (int i = 0; i < 16; i++)
			t[i] = sbox[s[(i + 4 * (i % 4)) % 16]];
		for (int c = 0; c < 16; c += 4) {
			u8 x = t[c] ^ t[c + 1] ^ t[c + 2] ^ t[c + 3];
			for (int i = 0; i < 4; i++)
				s[c + i] = (n < 10 ? t[c + i] ^ x ^ twice(t[c + i] ^ t[c + (i + 1) % 4]) : t[c + i]) ^ k[16 * n + c + i];
		}
	}
	for (int i = 0; i < 4; i++)                     /* the answer is backwards */
		sfr[(0x430C >> 2) + i] = (u32)s[15 - 4 * i] | (u32)s[14 - 4 * i] << 8 | (u32)s[13 - 4 * i] << 16 | (u32)s[12 - 4 * i] << 24;
}

/* ---- registers ---- */

static u32 radio24[0x10000 / 4];                /* the Bluetooth baseband: only kept, there is nothing behind it */
#define DUMP_CON 0x1CFCB4                       /* samples << 16 starts a recording; it is over when they are 0 */
static u32 *reg(u32 a)
{
	if (a - 0x1C0000 < sizeof radio24)
		return &radio24[(a - 0x1C0000) >> 2];
	if (a - 0x1E0000 < 0x20000)
		return &sfr[(a - 0x1E0000) >> 2];
	if (a - 0x100000 < 0x10000)
		return &sfr2[(a - 0x100000) >> 2];
	return NULL;
}
#define SFR(a) sfr[((a) - 0x1E0000) >> 2]

static int spi_target(void)                     /* 1 the external flash (PA3 low), 2 the display (PB5 low) */
{
	return !(SFR(0x1E5000) & 1 << 3) ? 1 : !(SFR(0x1E5040) & 1 << 5) ? 2 : 0;
}

static void spi_send(u8 b)
{
	int t = spi_target();
	if (t == 2)
		lcd_byte(b);
	else if (t == 1) {
		if (spi_n < 4)
			spi_cmd[spi_n] = b;
		spi_n++;
		if (spi_n == 1 && b == 0x9F)
			spi_id = 3;
		if (spi_n == 4 && (spi_cmd[0] == 0x03 || spi_cmd[0] == 0x0B)) {
			spi_addr = (u32)spi_cmd[1] << 16 | (u32)spi_cmd[2] << 8 | spi_cmd[3];
			spi_reading = 1;
		}
	}
}

static u8 spi_receive(void)
{
	static const u8 id[3] = {0xC4, 0x60, 0x15};
	if (spi_target() != 1)
		return 0xFF;
	if (spi_id)
		return id[3 - spi_id--];
	return spi_reading ? ext[spi_addr++ % sizeof ext] : 0xFF;
}

u32 io_read(u32 a, int n)
{
	u32 base = a & ~3u, v, *r = reg(base);
	if (!r) {
		return 0;
	}
	v = *r;
	switch (base) {
	case 0x101044: v = lock_bit; break;
	case 0x1E5004: v = 0xFFFF & ~(u32)ptt; break;
	case 0x1E5044: v = power_off_switch && power_lost ? 0xFFFF : 0xF7FF; break;    /* PB11 low: switched on */
	case 0x1E5084: case 0x1E50C4: v = 0xFFFF; break;
	case 0x1E3100: v |= 0x80; break;
	case 0x1E3104: if (battery >= 0) v = battery; break;
	case 0x1E3B00: case 0x1E3B04: v = seed = seed * 1103515245u + 12345; break;
	default: break;
	}
	v = (a & 3) ? v >> 8 * (a & 3) | v << (32 - 8 * (a & 3)) : v;
	return n == 4 ? v : v & ((1u << 8 * n) - 1);
}

static void p33_byte(u32 con)
{
	p33_seq[p33_n++] = SFR(0x1E3E0C) & 0xFF;
	if (p33_n < 3)
		return;
	p33_n = 0;
	u32 at = (con & 0x100 ? 0x8000 : 0) | (p33_seq[0] & 3) << 8 | p33_seq[1];
	u8 v = p33_seq[2];
	switch (p33_seq[0] & 0xE0) {
	case 0x80: SFR(0x1E3E0C) = p33[at]; break;
	case 0x20: p33[at] |= v; break;
	case 0x40: p33[at] &= v; break;
	default: p33[at] = v;
	}
	if (at == 0xA0 && v == 0x10)
		restart = 1;
	if (at == 0x8099)
		lcd_dc = p33[at] >> 1 & 1;
}

void io_write(u32 a, u32 v, int n)
{
	u32 base = a & ~3u, *r = reg(base), sh = 8 * (a & 3), mask;
	if (!r) {
		if (a - FLASH_BASE >= XIP_SIZE)
			bad_writes++;
		return;
	}
	mask = n == 4 && !sh ? 0xFFFFFFFFu : (n == 4 ? 0xFFFFFFFFu : (1u << 8 * n) - 1) << sh;
	u32 old = *r;
	v = (old & ~mask) | (v << sh & mask);
	*r = base == DUMP_CON ? v & 0xFFFF : v;          /* a recording is over at once, and silent */
	if (base - 0x1E0400 < 0x100 && (base & 0xF) == 0) {     /* a timer: pending as soon as it runs */
		if (v & 0x4000)
			v &= ~0xC000u;
		if (v & 3)
			v |= 0x8000;
		*r = v;
		return;
	}
	switch (base) {
	case 0x101044:
		if ((v & 0xFF) == 0xE7)
			lock_bit ^= 1;
		*r = lock_bit;
		break;
	case 0x1E5000:
		if (!(v & 8) && old & 8)
			spi_n = spi_id = spi_reading = 0;
		break;
	case 0x1E5040:                                  /* PB10: the latch that keeps the radio on */
		if (old >> 10 & 1 && !(v >> 10 & 1))
			power_lost = 1;
		else if (v >> 10 & 1)
			power_lost = 0;
		break;
	case 0x1E4300:
		if (v & 1)
			aes();
		*r = 0;                                 /* done at once */
		break;
	case 0x1E4304: case 0x1E4308: {
		u32 *w = base == 0x1E4304 ? aes_in : aes_key;
		w[0] = w[1];
		w[1] = w[2];
		w[2] = w[3];
		w[3] = v;
		break;
	}
	case 0x1E1D00:
		if (v & 0x4000)
			*r = v & ~0xC000u;
		break;
	case 0x1E1D08:
		if (SFR(0x1E1D00) & 0x1000)
			*r = spi_receive();
		else
			spi_send(v & 0xFF);
		SFR(0x1E1D00) |= 0x8000;
		break;
	case 0x1E1D10: {
		u32 at = SFR(0x1E1D0C), len = v & 0xFFFF;
		int in = SFR(0x1E1D00) & 0x1000;
		for (u32 k = 0; k < len; k++)
			if (in)
				mem_write(at + k, spi_receive(), 1);
			else
				spi_send(mem_read(at + k, 1));
		SFR(0x1E1D00) |= 0x8000;
		break;
	}
	case 0x1E3E08:
		if (v & 0x10) {
			p33_byte(v);
			v &= ~0x12u;
		}
		if (!(v & 1))
			p33_n = 0;
		*r = v;
		break;
	default: break;
	}
}

/* ---- the firmware's functions that are replaced or watched ---- */

#define HOOKS(X) \
	X(NONE, "") \
	X(DELAY_CORE, "delay")                  /* the core's waits: no time passes */ \
	X(DELAY_MS, "SYSTEM_DelayMs") X(DELAY_US, "SYSTEM_DelayUs") \
	X(MS, "SYSTEM_Ms") X(WAIT_UNTIL, "SYSTEM_WaitUntil") \
	X(EXT_INIT, "EXTFLASH_Init") X(EXT_ID, "EXTFLASH_ReadId") X(EXT_READ, "EXTFLASH_Read") X(EXT_ERASE, "EXTFLASH_Erase4K") \
	X(EXT_PROGRAM, "EXTFLASH_Program") X(EXT_STATUS, "EXTFLASH_ReadStatus") \
	X(EXT_READ_CORE, "core:EXTFLASH_Read") \
	X(UART_RX, "UART_Receive") X(UART_TX, "UART_Send") X(UART_START, "UART_SendStart") X(UART_PAUSE, "UART_PauseRx") \
	X(KEYS, "KEYBOARD_Poll") \
	X(ADV_START, "BT_LeAdvStart") X(ADV_STOP, "BT_LeAdvStop") \
	X(BK_READ, "BK4819_ReadRegister") X(BK_WRITE, "BK4819_WriteRegister") \
	X(SYSTEM_START, "_start") X(UPDATE_MODE, "core:UPDATE_Mode") \
	X(FLASH_READ, "FLASH_Read") X(FLASH_ERASE, "FLASH_Erase4K") X(FLASH_PROGRAM, "FLASH_Program") X(FLASH_DROP, "FLASH_DropCache") \
	X(RET0, "return 0") X(RET1, "return 1") X(PA_BIAS, "pa bias") X(PA_GAIN, "pa gain") X(CALIB_BYTE, "calib byte") \
	X(BT_INIT, "bt init") X(BT_RAW, "bt raw") X(BT_IS_ON, "bt is on") X(RAW, "raw clock") \
	X(BEEP, "FMRX_Beep") X(TONE2, "FMRX_Tone2") X(BEEP_END, "FMRX_BeepCancel") \
	X(WIRE_START, "WIRE_Start") X(WIRE_STOP, "WIRE_Stop") X(WIRE_ON, "WIRE_On") X(WIRE_COUNT, "WIRE_Count") X(WIRE_FILLED, "WIRE_Filled") \
	X(WIRE_START_RX, "WIRE_StartRx") X(WIRE_ON_INTERNAL, "WIRE_OnInternal") \
	X(PCM_START, "FMRX_PcmStart") X(PCM_PUT, "FMRX_PcmPut") X(PCM_QUEUED, "FMRX_PcmQueued") X(PCM_STOP, "FMRX_PcmStop")
enum {
#define X(id, name) H_##id,
	HOOKS(X)
#undef X
	H_COUNT
};
static const char *const kHook[H_COUNT] = {
#define X(id, name) name,
	HOOKS(X)
#undef X
};
EXPORT int emu_hook_count(void) { return H_COUNT; }
EXPORT const char *emu_hook_name(int k) { return k >= 0 && k < H_COUNT ? kHook[k] : ""; }

static u8 hook_flash[XIP_SIZE / 2];
static struct { u32 at; u8 hook; } hook_ram[2][16];    /* FLASH_* live in RAM: those of the core, those of the system */
static u32 ramfunc_end[2];

/* `system`: 1 for a symbol of the system, 0 for the core's */
EXPORT int emu_hook(u32 at, int hook, int system)
{
	if (at >= ROM_BASE) {
		for (int k = 0; k < 16; k++)
			if (!hook_ram[system][k].at || hook_ram[system][k].at == at) {
				hook_ram[system][k].at = at;
				hook_ram[system][k].hook = hook;
				return 1;
			}
		return 0;
	}
	if (at - FLASH_BASE >= XIP_SIZE)
		return 0;
	hook_flash[(at - FLASH_BASE) >> 1] = hook;
	return 1;
}

EXPORT void emu_ramfunc_end(int system, u32 end) { ramfunc_end[system] = end; }

static void ret(u32 v)
{
	cpu.R[0] = v;
	cpu.pc = cpu.rets;
}

static u32 look(void)
{
	if (!timed)
		return ++clock_ms;
	u64 n = (cpu.steps - clock_steps) + LOOK_COST;
	clock_steps = cpu.steps;
	n = n * 1000 / steps_per_ms + clock_part;
	clock_ms += (u32)(n / 1000);
	clock_part = (u32)(n % 1000);
	return clock_ms;
}

static void program(u8 *chip, u32 size, u32 at, u32 from, u32 n)
{
	for (u32 k = 0; k < n && at + k < size; k++)
		chip[at + k] &= mem_read(from + k, 1);
}

static int flash_ok(u32 at, u32 n)              /* the firmware's own limits: a write outside them is a fault */
{
	if (at >= (phase ? 0x56000u : 0xA000u) && at + n <= 0x7B000)
		return 1;
	bad_writes++;
	return 0;
}

/* ---- the BK4819 and what is on the air ----
 *
 * Stations (from the page) have a frequency, a level and perhaps a CTCSS tone. The chip hears them through its filter
 * at the frequency it is tuned to, over a little noise; the squelch compares with the firmware's own thresholds
 * (REG_78). The noise floor, the filter's slopes and the times are guesses, not measured. */
#define STATIONS 24
static struct { u32 f; int level; u32 ctcss; } station[STATIONS];    /* level: half dB above -160 dBm */
static u32 ctc1;                                /* REG_07's first tone word: the CTCSS listened for */
static int squelch_open;
static u32 squelch_f, air_seed = 7;
static u8 fsk[4096];                            /* a packet at the modem, as a transmitter's FIFO had it */
static int fsk_len, fsk_pos;                    /* pos -2: its sync word not taken yet */
static u32 fsk_f, fsk_until, fsk_from;          /* from: when its sync word was taken */
static u8 dtmf[32];
static int dtmf_n;
static u8 sent[4096];                           /* what the firmware puts into the modem to send */
static u32 sent_n, sent_len;

static u32 tuned(void) { return (bk[0x38] & 0xFFFF) | bk[0x39] << 16; }

static int strongest(int *who)                  /* half dB above -160 dBm */
{
	int best = 0, half = (bk[0x43] & 0x7000) == 0x3000 ? 850 : 450;  /* 10 Hz: the wide filter or the narrow one */
	u32 f = tuned();
	*who = -1;
	for (int k = 0; k < STATIONS; k++) {
		int d, l = station[k].level;
		if (!station[k].f)
			continue;
		d = (int)(station[k].f - f);
		d = (d < 0 ? -d : d) - half;
		if (d > 4000)
			continue;
		if (d > 0)
			l -= d / 5;                     /* 1 dB each 100 Hz */
		if (l > best) {
			best = l;
			*who = k;
		}
	}
	return best;
}

static int rssi(int *who)
{
	int noise, l;
	air_seed = air_seed * 1103515245u + 12345;
	noise = 66 + (int)(air_seed >> 16 & 7) - 3;     /* about -127 dBm */
	if (rx_on == 1) {
		*who = STATIONS;
		return 180 + (int)(air_seed >> 20 & 1);
	}
	l = strongest(who);
	if (l <= noise)
		*who = -1;
	return l > noise ? l + (int)(air_seed >> 20 & 1) : noise;
}

static int receiving(void) { return bk[0x30] && !(bk[0x30] & 2); }

/* ---- the receive-audio wire ----
 *
 * A change some owners make to the radio (docs/RX-WIRE.md of Open UV-5R Mini): the BK4819's audio goes to PC6 too, where
 * the processor reads it 24 000 times a second on Timer 1's interrupt. There are no interrupts here: src/driver/wire.c
 * is replaced, and what it was given to call gets its 32 samples when their time has come, between two instructions,
 * with every register put back after it. The sound of one station comes from the page; its place in the ring is the
 * radio's time. How loud noise is beside a weak signal is a guess. */
#define WIRE_BLOCK 32
#define WIRE_RING  65536u
#define WIRE_BACK  0x021FFF00u                  /* where the called function returns to: nothing is there */
#define IPMASK     0x10F1A8u
static s16 wire_ring[WIRE_RING];
static u32 wire_from, wire_to;                  /* the samples that are there, by their time */
/* The other way to the same sound, in every radio: it comes back to the right output of the processor's DAC, and the converter
 * can read it there (channel 15). From v1.0.29 on the firmware takes it when there is no wire (WIRE_StartRx, driver/wire.c, whose
 * two settings are at wire_choice); before that the SSTV app does so by itself (sstv_dac.h of UV-5R-Mini-Apps). */
#define ADC_CON 0x1E3100
#define DAC_CON1 0x1E19C4                       /* bits 21 and 25: the right output is on */
static u32 wire_choice[2];
static int wire_internal;
static int wire_there, wire_station = -1;       /* is the wire soldered in; whose sound the ring has */
static u32 wire_tap, wire_at, wire_count, wire_seed = 1;
static u64 wire_look;                           /* no need to look at the clock before this many steps */
static int wire_busy;
static Cpu wire_keep;

static u32 wire_now(void)                       /* the time in samples: 24 a millisecond */
{
	u64 part = clock_part + (cpu.steps - clock_steps) * 1000 / steps_per_ms;
	return clock_ms * 24 + (u32)(part * 24 / 1000);
}

static int wire_noise(int size)                 /* -size to size */
{
	wire_seed = wire_seed * 1103515245u + 12345;
	return (int)((wire_seed >> 16 & 0x7FFF) * (u32)(2 * size + 1) >> 15) - size;
}

/* The chip's own tone at its audio output, too low for the speaker: with it new apps find out whether the wire is there
 * (wirecheck.h of UV-5R-Mini-Apps, which measured 12.8 converter steps on a radio with it) */
static int wire_tone(u32 t)
{
	if (bk[0x30] != 0x0302 || !(bk[0x70] & 0x8000))
		return 0;
	u32 at = (u32)((u64)t * bk[0x71] * 65536u / (24000u * 1032u / 100u)) & 0xFFFF;
	int x = (int)(at & 0x7FFF), y = (int)((s64)x * (0x8000 - x) >> 13);       /* half a wave, 0 to 32768 */
	y = y * 205 / 32768 * (int)(bk[0x70] >> 8 & 0x7F) / 32;
	return at & 0x8000 ? -y : y;
}

static void wire_block(void)
{
	u32 now = wire_now();
	if ((s32)(now - wire_at) < WIRE_BLOCK) {
		wire_look = cpu.steps + (u64)(WIRE_BLOCK - (s32)(now - wire_at)) * (steps_per_ms / 24);
		return;
	}
	if (cpu.then >= 0 || io_read(IPMASK, 4))             /* in an if-block, or interrupts are held */
		return;
	int own = (SFR(ADC_CON) >> 8 & 15) == 15 && (SFR(DAC_CON1) & (1u << 21 | 1u << 25)) != (1u << 21 | 1u << 25);
	int there = wire_there || wire_internal || own, rest = wire_internal ? 0 : own ? -1760 : -672;
	int who = -1, noise = 2600, l = receiving() ? strongest(&who) : 0;
	if (who >= 0 && l > 66)                         /* it gets quieter by half each 4 dB over the noise */
		noise >>= (l - 66) / 8 < 7 ? (l - 66) / 8 : 7;
	wire_keep = cpu;
	wire_busy = 1;
	cpu.sp = (cpu.sp - 2 * WIRE_BLOCK - 32) & ~7u;
	for (u32 k = 0; k < WIRE_BLOCK; k++) {
		u32 t = wire_at + k;
		int v = rest + (there ? receiving() ? wire_noise(noise) : wire_tone(t) : wire_noise(16));
		if (there && who >= 0 && who == wire_station && t - wire_from < wire_to - wire_from)
			v += wire_ring[t % WIRE_RING];
		v = v > 8176 ? 8176 : v < -8192 ? -8192 : v & ~15;       /* ten bits, as the converter has them */
		mem_write(cpu.sp + 2 * k, (u32)v & 0xFFFF, 2);
	}
	wire_at += WIRE_BLOCK;
	wire_count += WIRE_BLOCK;
	if (now - wire_at > 24000)                      /* it slept: what was missed is gone */
		wire_at = now;
	cpu.R[0] = cpu.sp;
	cpu.R[1] = WIRE_BLOCK;
	cpu.rets = WIRE_BACK;
	cpu.pc = wire_tap;
}

static void wire_done(void)
{
	u64 steps = cpu.steps;
	cpu = wire_keep;
	cpu.steps = steps;
	wire_busy = 0;
	wire_look = 0;
}

EXPORT s16 *emu_wire(void) { return wire_ring; }
EXPORT u32 emu_wire_size(void) { return WIRE_RING; }
EXPORT void emu_wire_set(int there, int who) { wire_there = there; wire_station = who; }
EXPORT void emu_wire_has(u32 from, u32 to) { wire_from = from; wire_to = to; }
EXPORT s16 *emu_pcm(void);
EXPORT u32 emu_pcm_take(void);
/* The processor's clock while an app reads the wire, in instructions a millisecond: from v1.0.28 on the firmware makes it
 * 160 MHz (APP_WireStart in fmrx.c) */
EXPORT void emu_wire_clock(u32 steps) { wire_steps = steps; }
EXPORT void emu_wire_choice(u32 chosen, u32 found) { wire_choice[0] = chosen; wire_choice[1] = found; }
EXPORT int emu_wire_on(void) { return wire_tap != 0; }
EXPORT u32 emu_tuned(void) { return tuned(); }

static int squelch(void)
{
	int who, l, limit;
	if (!receiving())
		return squelch_open = 0;
	l = rssi(&who);
	if (squelch_f != tuned()) {
		squelch_f = tuned();
		squelch_open = 0;
	}
	limit = squelch_open ? bk[0x78] & 0xFF : bk[0x78] >> 8 & 0xFF;
	return squelch_open = l >= limit && who >= 0;
}

static u32 heard_tone(void)                     /* the CTCSS of the station heard, in REG_07's unit */
{
	int who;
	rssi(&who);
	return receiving() && who >= 0 && who < STATIONS ? station[who].ctcss * 206489u / 100000u : 0;
}

static int modem(void)                          /* a packet is there and the receiver is set up for one */
{
	int d = (int)(fsk_f - tuned());
	if (fsk_len && (s32)(clock_ms - fsk_until) > 0)
		fsk_len = 0;
	return fsk_len && bk[0x59] & 0x1000 && bk[0x3F] & 0x1000 && (!fsk_f || (d < 600 && d > -600));
}

/* What the modem has to say of it: its sync word; four more words (REG_5E) in the FIFO, which fills as fast as the bits
 * come (REG_72); the end, when it has as many bytes as the window (REG_5D) is long. After a shorter packet it says nothing
 * more: the count stops with the carrier, and the firmware takes what is left after a while. */
static u32 modem_flags(void)
{
	if (!modem())
		return 0;
	if (fsk_pos < 0)
		return 2;
	int k = (int)(bk[0x5E] & 7) * 2, window = (int)((bk[0x5D] >> 8 & 0xFF) | (bk[0x5D] & 0xE0) << 3) + 1;
	u32 came = (u32)((u64)(clock_ms - fsk_from) * bk[0x72] / 82593u);       /* bytes: 24778 is 2400 bits a second */
	if (came < (u32)(fsk_pos + k))
		return 0;
	return fsk_pos + k >= window ? 0x3000 : fsk_pos + k <= fsk_len ? 0x1000 : 0;
}

static u32 bk_read(u32 r)
{
	int who;
	u32 v, t;
	switch (r) {
	case 0x0C:
		v = squelch() ? 2 : 0;
		if (modem_flags() || bk[0x59] & 0x800 || (dtmf_n && v && bk[0x24] & 0x20))
			v |= 1;
		t = heard_tone();
		if (t && t + t / 60 >= ctc1 && t <= ctc1 + ctc1 / 60)
			v |= 0x400;
		return v;
	case 0x67: return receiving() ? (u32)rssi(&who) : 0;
	case 0x65: return squelch() ? 12 : 70;          /* noise */
	case 0x63: return 0;                            /* glitches */
	case 0x64: return squelch() ? 900 : 40;
	case 0x68: t = heard_tone(); return t ? t : 0x8000;     /* the tone scan */
	case 0x69: return 0x8000;                       /* never a DCS word */
	case 0x0D: case 0x0E: {                         /* the frequency counter: another radio very close */
		int best = 220, k = -1;
		for (int n = 0; n < STATIONS; n++)
			if (station[n].f && station[n].level >= best) {
				best = station[n].level;
				k = n;
			}
		return k < 0 ? 0x8000 : r == 0x0D ? station[k].f >> 16 : station[k].f & 0xFFFF;
	}
	case 0x5F:
		if (fsk_len && fsk_pos >= 0) {
			v = fsk_pos + 1 < fsk_len ? fsk[fsk_pos] | fsk[fsk_pos + 1] << 8 : 0;
			fsk_pos += 2;
			if (fsk_pos >= fsk_len)
				fsk_len = 0;
			return v;
		}
		return 0;
	default: return bk[r];
	}
}

static u32 bk_read_plain(u32 r)                 /* as boot_chain.py, for the comparison with it */
{
	int heard = bk[0x30] && (rx_on == 1 || (u32)rx_on == tuned());
	return r == 0x0C ? (heard ? 2 : 0) : r == 0x67 ? (heard ? 180 : 60) : bk[r];
}

static void bk_write(u32 r, u32 v)
{
	bk[r] = v;
	if (r == 0x07 && v < 0x2000)
		ctc1 = v;
	if (r == 0x59 && v & 0x8000)
		sent_n = 0;
	if (r == 0x5F && sent_n + 2 <= sizeof sent) {
		sent[sent_n++] = v & 255;
		sent[sent_n++] = v >> 8;
	}
	if (r == 0x59 && v & 0x800)
		sent_len = sent_n;
	if (r == 0x02) {                                /* the interrupts that were there; reading them takes them */
		bk[2] = bk[0x59] & 0x800 ? 0x8000 : 0;
		if (!timed)
			return;
		if (dtmf_n && bk[0x24] & 0x20 && squelch()) {
			bk[2] = 0x800;
			bk[0x0B] = (u32)dtmf[0] << 8;
			dtmf_n--;
			for (int k = 0; k < dtmf_n; k++)
				dtmf[k] = dtmf[k + 1];
		} else if ((bk[2] = modem_flags()) == 2) {
			fsk_pos = 0;
			fsk_from = clock_ms;
		}
	}
}

/* ---- an app's own sound ----
 *
 * Decoded voice, 8 000 samples a second: src/platform/jl_sdk/fmrx.c keeps 512 and plays them. Here they go to the page as
 * they come, and what is left of the queue is told from the time. */
#define PCM_KEEP 512
static s16 pcm[16384];
static u32 pcm_n;                               /* not yet taken by the page */
static u32 pcm_queued, pcm_time;
static int pcm_on;

static u32 pcm_left(void)
{
	u32 now = wire_now() / 3, gone = now - pcm_time;
	pcm_time = now;
	return pcm_queued = gone < pcm_queued ? pcm_queued - gone : 0;
}

static void do_hook(int h)
{
	wire_look = 0;                                  /* time may have passed in it */
	u32 *R = cpu.R;
	switch (h) {
	case H_DELAY_CORE: ret(R[0]); break;
	case H_DELAY_MS:
		if (timed)
			clock_ms += R[0];
		ret(0);
		break;
	case H_DELAY_US:
		if (timed) {
			clock_part += R[0] < 1000000 ? R[0] : 1000000;
			clock_ms += clock_part / 1000;
			clock_part %= 1000;
		}
		ret(R[0]);
		break;
	case H_MS: ret(look()); break;
	case H_RAW: look(); ret(clock_ms * 375 + clock_part * 3 / 8); break;     /* Timer 2 as it counts: 375 kHz */
	case H_WAIT_UNTIL:
		if (timed && (s32)(R[0] - clock_ms) > 0) {
			clock_ms = R[0];
			clock_part = 0;
			clock_steps = cpu.steps;
		}
		ret(0);
		break;
	case H_EXT_INIT: case H_EXT_STATUS: case H_RET0: ret(0); break;
	case H_RET1: ret(1); break;
	case H_PA_BIAS: ret(R[1] & 255 ? 40 : 100); break;
	case H_PA_GAIN: ret(0x80); break;
	case H_CALIB_BYTE: {                            /* made up: the battery's six levels, 43.5 mV a step */
		static const u8 level[6] = {149, 161, 168, 172, 177, 182};
		u32 o = R[0] & 0xFFFF;
		ret(o >= 0x200 && o < 0x206 ? level[o - 0x200] : 0xFF);
		break;
	}
	case H_BEEP: play(R[0], 0, R[1]); ret(1); break;
	case H_TONE2: play(R[0], R[1], R[2]); ret(1); break;
	case H_BEEP_END: play(0, 0, 0); ret(0); break;
	case H_BT_INIT: bt_on = !!R[0]; ret(0); break;
	case H_BT_RAW: bt_on = !!R[0]; ret(1); break;
	case H_BT_IS_ON: ret(bt_on); break;
	case H_EXT_ID: ret(0xC46015); break;
	case H_EXT_READ:
		for (u32 k = 0; k < R[2]; k++)
			mem_write(R[1] + k, R[0] + k < sizeof ext ? ext[R[0] + k] : 0xFF, 1);
		ret(0);
		break;
	case H_EXT_READ_CORE:
		/* The core reads the waiting patch by driving pins. Until the chip select, the clock, the data line and the
		 * display's chip select are outputs, nothing is sent and the pulled-up line reads 0xFF. */
		for (u32 k = 0; k < R[2]; k++) {
			int out = !(SFR(0x1E5008) & 1 << 3 || SFR(0x1E5048) & (1 << 0 | 1 << 1 | 1 << 5));
			mem_write(R[1] + k, out && R[0] + k < sizeof ext ? ext[R[0] + k] : 0xFF, 1);
		}
		ret(0);
		break;
	case H_EXT_ERASE:
		if (R[0] + 0x1000 <= sizeof ext)
			memset(ext + R[0], 0xFF, 0x1000);
		ext_writes++;
		ret(0);
		break;
	case H_EXT_PROGRAM: program(ext, sizeof ext, R[0], R[1], R[2]); ext_writes++; ret(0); break;
	case H_UART_RX: {
		u32 n = 0;
		if (uart_r == uart_w) {
			idle_looks++;
			if (looks_left > 0)
				looks_left--;
		}
		while (n < R[1] && uart_r != uart_w)
			mem_write(R[0] + n++, uart_in[uart_r++ % sizeof uart_in], 1);
		ret(n);
		break;
	}
	case H_UART_TX: case H_UART_START: {
		u32 n = R[1];
		for (u32 k = 0; k < n && uart_o < sizeof uart_out; k++)
			uart_out[uart_o++] = mem_read(R[0] + k, 1);
		ret(h == H_UART_START ? n : 0);
		break;
	}
	case H_UART_PAUSE: uart_r = uart_w; ret(0); break;
	case H_KEYS:
		if (key_now >= 0 && key_hold > 0) {
			ret(key_now);
			if (key_hold < 1 << 30 || key_up)
				key_hold--;
		} else {
			key_now = -1;
			ret(255);
		}
		break;
	case H_ADV_START: ret(1); break;
	case H_ADV_STOP: ret(0); break;
	case H_WIRE_START: case H_WIRE_START_RX:
		if (wire_tap || !R[0]) {
			ret(0);
			break;
		}
		wire_internal = 0;
		if (h == H_WIRE_START_RX && wire_choice[0]) {   /* RX AUDIO: 0 AUTO, 1 INTERNAL, 2 WIRE; what was found: 2 none */
			u32 c = mem_read(wire_choice[0], 1);
			wire_internal = c == 1 || (!c && mem_read(wire_choice[1], 1) == 2);
		}
		look();
		steps_per_ms = wire_steps;
		wire_tap = R[0];
		wire_at = wire_now();
		wire_count = 0;
		ret(1);
		break;
	case H_WIRE_ON_INTERNAL: ret(wire_tap && wire_internal); break;
	case H_PCM_START:
		if (wire_tap && wire_internal) {        /* the DAC is lent: no voice on the speaker */
			ret(0);
			break;
		}
		pcm_on = 1; pcm_queued = 0; pcm_time = wire_now() / 3; ret(1); break;
	case H_PCM_STOP: pcm_on = 0; pcm_queued = 0; ret(0); break;
	case H_PCM_QUEUED: ret(pcm_left()); break;
	case H_PCM_PUT: {
		u32 n = 0, room = pcm_on ? PCM_KEEP - pcm_left() : 0;
		for (; n < R[1] && n < room; n++)
			if (pcm_n < sizeof pcm / sizeof *pcm)
				pcm[pcm_n++] = (s16)mem_read(R[0] + 2 * n, 2);
		pcm_queued += n;
		ret(n);
		break;
	}
	case H_WIRE_STOP: look(); steps_per_ms = STEPS_PER_MS; wire_tap = 0; ret(0); break;
	case H_WIRE_ON: ret(wire_tap != 0); break;
	case H_WIRE_COUNT: ret(wire_count); break;
	case H_WIRE_FILLED: ret(0); break;
	case H_BK_READ: ret(timed ? bk_read(R[0] & 127) : bk_read_plain(R[0] & 127)); break;
	case H_BK_WRITE: bk_write(R[0] & 127, R[1] & 0xFFFF); ret(0); break;
	case H_SYSTEM_START: phase = 1; break;
	case H_UPDATE_MODE: cpu_stop("the radio is in its update mode", cpu.pc, ""); break;
	case H_FLASH_READ:
		for (u32 k = 0; k < R[2]; k++)
			mem_write(R[1] + k, R[0] + k < sizeof nor ? nor[R[0] + k] : 0xFF, 1);
		ret(0);
		break;
	case H_FLASH_ERASE:
		if (flash_ok(R[0], 0x1000)) {
			memset(nor + R[0], 0xFF, 0x1000);
			window(R[0], 0x1000);
			nor_writes++;
		}
		ret(0);
		break;
	case H_FLASH_PROGRAM:
		if (flash_ok(R[0], R[2])) {
			program(nor, sizeof nor, R[0], R[1], R[2]);
			window(R[0], R[2]);
			nor_writes++;
		}
		ret(0);
		break;
	case H_FLASH_DROP: cpu_drop(R[0], R[1]); ret(0); break;
	default: break;
	}
}

/* ---- running ---- */

void board_stopped(const char *why, u32 at, const char *what)
{
	char *p = message, *end = message + 120;
	while (*why && p < end)
		*p++ = *why++;
	memcpy(p, " at ", 4);
	p += 4;
	for (int k = 28; k >= 0; k -= 4)
		*p++ = "0123456789abcdef"[at >> k & 15];
	*p++ = ' ';
	end = message + sizeof message - 1;
	while (*what && p < end)
		*p++ = *what++;
	*p = 0;
}

/* the mask ROM's few routines (stand-ins; there is no copy of the ROM here) */
static void rom(void)
{
	u32 *R = cpu.R, k;
	switch (cpu.pc) {
	case 0x021127A8: case 0x021127AC: {             /* memcpy, memmove */
		if (R[0] <= R[1])
			for (k = 0; k < R[2]; k++)
				mem_write(R[0] + k, mem_read(R[1] + k, 1), 1);
		else
			for (k = R[2]; k--;)
				mem_write(R[0] + k, mem_read(R[1] + k, 1), 1);
		break;
	}
	case 0x021127B4:                                /* memset */
		for (k = 0; k < R[2]; k++)
			mem_write(R[0] + k, R[1], 1);
		break;
	case 0x021127B0: {                              /* memcmp */
		u32 v = 0;
		for (k = 0; k < R[2] && !v; k++) {
			int d = (int)mem_read(R[0] + k, 1) - (int)mem_read(R[1] + k, 1);
			v = d > 0 ? 1 : d < 0 ? 0xFFFFFFFFu : 0;
		}
		R[0] = v;
		break;
	}
	default:
		cpu_stop("a routine of the mask ROM that is not here", cpu.pc, "");
		return;
	}
	cpu.pc = cpu.rets;
	cpu.steps++;
}

static void one(void)
{
	if (wire_busy) {
		if (cpu.pc == WIRE_BACK)
			wire_done();
	} else if (wire_tap && cpu.steps >= wire_look)
		wire_block();
	u32 pc = cpu.pc;
	if (pc >= ROM_BASE) {
		for (int k = 0; k < 16 && hook_ram[phase][k].at; k++)
			if (hook_ram[phase][k].at == pc) {
				do_hook(hook_ram[phase][k].hook);
				return;
			}
		if (pc < ramfunc_end[phase])
			cpu_step();
		else
			rom();
		return;
	}
	if (pc - FLASH_BASE < XIP_SIZE && hook_flash[(pc - FLASH_BASE) >> 1]) {
		do_hook(hook_flash[(pc - FLASH_BASE) >> 1]);
		if (cpu_stopped)
			return;
	}
	cpu_step();                                     /* after a replaced function: the instruction it returns to */
}

/* Runs until the clock reaches `ms`, `steps` instructions have run, the firmware restarts the chip or something stops
 * it. 0: time reached, 1: steps used up, 2: restart asked for, 3: stopped (emu_message), 4: the latch let go. */
EXPORT int emu_run(u32 ms, u32 steps)
{
	u64 end = cpu.steps + steps;
	while (!cpu_stopped) {
		if ((s32)(clock_ms - ms) >= 0)
			return 0;
		if (cpu.steps >= end)
			return 1;
		if (restart)
			return 2;
		if (power_lost)
			return 4;
		one();
	}
	return 3;
}

/* for the tests: until the empty cable has been asked `looks` more times, or `steps` more instructions */
EXPORT int emu_run_looks(int looks, u32 steps)
{
	u64 end = cpu.steps + steps;
	looks_left = looks;
	while (!cpu_stopped && looks_left && cpu.steps < end)
		one();
	return looks_left;
}

EXPORT u32 emu_hash(int n, int every, u32 *out)  /* for the tests: a check of the state every `every` instructions */
{
	int k = 0;
	u64 next = cpu.steps;
	while (k < n && !cpu_stopped) {
		if (cpu.steps >= next) {
			u32 h = 2166136261u;
			for (int r = 0; r < 16; r++)
				h = (h ^ cpu.R[r]) * 16777619u;
			h = (h ^ cpu.flags) * 16777619u;
			h = (h ^ cpu.sp) * 16777619u;
			h = (h ^ cpu.pc) * 16777619u;
			out[2 * k] = (u32)cpu.steps;
			out[2 * k++ + 1] = h;
			next = cpu.steps + every;
		}
		one();
	}
	return k;
}

EXPORT void emu_state(u32 *out)
{
	memcpy(out, cpu.R, 64);
	out[16] = cpu.flags;
	out[17] = cpu.sp;
	out[18] = cpu.pc;
	out[19] = cpu.rets;
	out[20] = (u32)cpu.steps;
	out[21] = clock_ms;
	out[22] = bad_writes;
	out[23] = phase;
}

/* A new image: `n` bytes at emu_nor() + APP_AT + 0x100 as built, not encrypted. The rest of the app area is erased. */
EXPORT void emu_install(u32 n)
{
	u32 len = (0x100 + n + 31) & ~31u;
	memset(nor, 0xFF, APP_AT + 0x100);
	memset(nor + APP_AT + 0x100 + n, 0xFF, sizeof nor - APP_AT - 0x100 - n);
	for (u32 k = 0; k < len; k += 32)
		crypt32(APP_AT + k, nor + APP_AT + k);
}

/* Power on. What is in the two flash chips stays. */
EXPORT void emu_power_on(int real_time)
{
	memset(ram, 0, sizeof ram);
	memset(ram2, 0, sizeof ram2);
	memset(sfr, 0, sizeof sfr);
	memset(sfr2, 0, sizeof sfr2);
	memset(p33, 0, sizeof p33);
	memset(bk, 0, sizeof bk);
	memset(lcd, 0, sizeof lcd);
	SFR(0x1E5008) = SFR(0x1E5048) = 0xFFFFFFFF;     /* the ports are inputs at reset */
	window(APP_AT, APP_END - APP_AT);
	p33_n = 0;
	lock_bit = 0;
	phase = restart = power_lost = 0;
	idle_looks = 0;
	timed = real_time;
	clock_ms = clock_part = 0;
	clock_steps = 0;
	key_now = -1;
	uart_r = uart_w = uart_o = 0;
	message[0] = 0;
	lcd_dc = lcd_cmd = lcd_args = 0;
	lcd_hi = -1;
	bad_writes = 0;
	bt_on = 0;
	tones = 0;
	memset(station, 0, sizeof station);
	fsk_len = dtmf_n = squelch_open = 0;
	wire_tap = wire_busy = wire_internal = 0;
	SFR(DAC_CON1) = 1u << 21 | 1u << 25;            /* as the firmware leaves the DAC for its key beeps, which are not played here */
	steps_per_ms = STEPS_PER_MS;
	pcm_on = 0;
	pcm_n = pcm_queued = 0;
	wire_from = wire_to = 0;
	ctc1 = sent_n = sent_len = 0;
	cpu_reset();
}

/* ---- the page's side ---- */

EXPORT void emu_key(int k, int looks)           /* held for that many looks of the keyboard; 0: until emu_key_up */
{
	key_now = k;
	key_hold = looks ? looks : 1 << 30;
	key_up = 0;
}

EXPORT void emu_key_up(int least)               /* let go, but not before `least` looks since it was pressed */
{
	if (key_now < 0 || key_hold < 1 << 29)
		return;
	key_hold = least;
	key_up = 1;
}

EXPORT void emu_ptt(int mask) { ptt = (mask & 1 ? 0x10 : 0) | (mask & 2 ? 0x1000 : 0); }
EXPORT void emu_signal(int f) { rx_on = f; }    /* 0 none, 1 on every frequency, else only on f (10 Hz) */
EXPORT void emu_station(int k, u32 f, int dbm, u32 ctcss)      /* f in 10 Hz, 0: gone; ctcss in 0.1 Hz, 0: none */
{
	if (k < 0 || k >= STATIONS)
		return;
	station[k].f = f;
	station[k].level = (dbm + 160) * 2;
	station[k].ctcss = ctcss;
}
EXPORT int emu_heard(void)                      /* the station heard now, STATIONS for emu_signal(1), or -1 */
{
	int who;
	if (!receiving())
		return -1;
	rssi(&who);
	return who;
}
EXPORT u8 *emu_fsk(void) { return fsk; }
EXPORT int emu_fsk_put(int n, u32 f, u32 ms)    /* n bytes at emu_fsk() are a packet on f (0: any), for so long */
{
	if (n < 2 || n > (int)sizeof fsk)
		return 0;
	fsk_len = n;
	fsk_pos = -2;
	fsk_f = f;
	fsk_until = clock_ms + ms;
	return 1;
}
EXPORT void emu_dtmf(int code) { if (dtmf_n < (int)sizeof dtmf) dtmf[dtmf_n++] = code & 15; }
EXPORT u8 *emu_sent(void) { return sent; }
EXPORT u32 emu_sent_take(void) { u32 n = sent_len; sent_len = 0; return n; }
EXPORT void emu_battery(int adc) { battery = adc; }     /* the converter's result, 10.875 mV a step; -1 not set */
s16 *emu_pcm(void) { return pcm; }
u32 emu_pcm_take(void) { u32 n = pcm_n; pcm_n = 0; return n; }
EXPORT const void *emu_tones(void) { return tone; }
EXPORT u32 emu_tones_take(void) { u32 n = tones; tones = 0; return n; }
EXPORT u32 emu_nor_writes(void) { return nor_writes; }
EXPORT u32 emu_ext_writes(void) { return ext_writes; }
EXPORT u32 emu_bad_writes(void) { return bad_writes; }
EXPORT u32 emu_clock(void) { return clock_ms; }
EXPORT u32 emu_bk(int r) { return bk[r & 127]; }
EXPORT u32 emu_port_b(void) { return SFR(0x1E5040); }   /* PB6 lamp, PB7 backlight, PB9 green LED */
EXPORT u32 emu_port_r(void) { return p33[0x8099]; }     /* PR0 red LED */
EXPORT u32 emu_steps(void) { return (u32)cpu.steps; }
EXPORT int emu_looks(void) { return idle_looks; }

EXPORT void emu_uart_put(int b)
{
	if (uart_w - uart_r < sizeof uart_in)
		uart_in[uart_w++ % sizeof uart_in] = b;
}

EXPORT u8 *emu_uart_out(void) { return uart_out; }
EXPORT u32 emu_uart_take(void) { u32 n = uart_o; uart_o = 0; return n; }
