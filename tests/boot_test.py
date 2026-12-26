#!/usr/bin/env python3
"""The firmware in core/ against the Python emulator of Open UV-5R Mini, instruction by instruction.

    python3 tests/boot_test.py --isa ../pi32v2-isa --open ../Open-UV5R-Mini --nm <pi32v2-llvm>/bin/llvm-nm
        [--looks 400] [--keys 100:10,200:5] [--every 1]

Both run the same image (build/fw of --open) from power-on. Registers, flags, sp and pc are compared every --every
instructions, then the two pictures of the display. --keys: at that look at the empty cable, that key. A clock that
counts looks is used on both sides, so the runs are the same each time.
"""
import argparse
import ctypes as C
import io
import json
import os
import subprocess
import sys
import tempfile
import time

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, 'tools'))
import pack  # noqa: E402


class Quiet(io.StringIO):
    """What the other emulator prints, kept; it may set up its output as it does a console's."""
    def reconfigure(self, **_):
        pass


M = 0xFFFFFFFF


def native():
    out = os.path.join(tempfile.mkdtemp(), 'emu.so')
    subprocess.run(['gcc', '-O2', '-shared', '-fPIC', '-I', os.path.join(ROOT, 'core'), os.path.join(ROOT, 'core', 'cpu.c'),
                    os.path.join(ROOT, 'core', 'board.c'), '-o', out, '-lm'], check=True)
    lib = C.CDLL(out)
    for n in ('emu_nor', 'emu_ext', 'emu_ram', 'emu_lcd', 'emu_uart_out'):
        getattr(lib, n).restype = C.c_void_p
    lib.emu_hook_name.restype = lib.emu_message.restype = C.c_char_p
    return lib


def load(lib, image, p, page=False):
    ids = {lib.emu_hook_name(k).decode(): k for k in range(lib.emu_hook_count())}
    for at, h, system in p['hooks'] + (p['page'] if page else []):
        assert lib.emu_hook(at, ids[h], system), h
    for k in (0, 1):
        lib.emu_ramfunc_end(k, p['ramfuncEnd'][k])
    C.memset(lib.emu_ext(), 0xFF, 0x200000)
    C.memmove(lib.emu_nor() + 0x4100, image, len(image))
    lib.emu_install(len(image))


class Done(Exception):
    pass


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--isa', default=os.path.join(os.path.dirname(ROOT), 'pi32v2-isa'))
    ap.add_argument('--open', default=os.path.join(os.path.dirname(ROOT), 'Open-UV5R-Mini'))
    ap.add_argument('--nm', required=True)
    ap.add_argument('--looks', type=int, default=400)
    ap.add_argument('--keys', default='100:10,200:5')
    ap.add_argument('--every', type=int, default=1)
    a = ap.parse_args()
    keys = dict(map(int, x.split(':')) for x in a.keys.split(',')) if a.keys else {}
    fw = os.path.join(a.open, 'build', 'fw')
    image = open(os.path.join(fw, 'firmware.bin'), 'rb').read()
    lib = native()
    load(lib, image, pack.pack(a.nm, fw))
    lib.emu_power_on(0)

    sys.path[:0] = [os.path.join(a.open, 'emu'), os.path.join(a.open, 'tools')]
    import uv5r_emu as E
    import boot_chain
    state, st = {}, (C.c_uint32 * 24)()

    def ours():
        lib.emu_state(st)
        return list(st[:19])

    def run(m, limit):
        """Machine.run, with our side one step behind."""
        cpu, n = m.cpu, 0
        m.hot = {}
        state['m'] = m
        ring = []
        chunk = (C.c_uint32 * 2)()
        while True:
            if cpu.steps % a.every == 0:
                o, t = ours(), [x & M for x in cpu.R] + [cpu.flags, cpu.sp & M, cpu.pc & M]
                ring = ring[-7:] + [t[18]]
                if o != t:
                    names = ['r%d' % k for k in range(16)] + ['flags', 'sp', 'pc']
                    print('DIFFERS after %d instructions, last pcs %s' % (cpu.steps, ' '.join('%x' % x for x in ring)), file=sys.stderr)
                    print('  ' + ', '.join('%s: C %x, Python %x' % (q, x, y) for q, x, y in zip(names, o, t) if x != y), file=sys.stderr)
                    if lib.emu_message():
                        print('  C stopped: ' + lib.emu_message().decode(), file=sys.stderr)
                    state['bad'] = True
                    raise Done
            m.step()
            lib.emu_hash(1, 1, chunk)
            n += 1
    E.Machine.run = run

    class Lines:
        n = 0

        def readline(self):
            self.n += 1
            if self.n > a.looks:
                return ''
            if self.n in keys:
                lib.emu_key(keys[self.n], 60)
                return 'KEY %d\n' % keys[self.n]
            return '\n'
    out, sys.stdin, sys.stdout = sys.stdout, Lines(), Quiet()
    syms = pack.symbols
    boot_chain.symbols = lambda nm, elf: syms(a.nm, elf)
    sys.argv = ['boot_chain.py', '--isa', a.isa, '--dir', fw, '--serve', '--lcd']
    t = time.time()
    try:
        boot_chain.main()
    except Done:
        pass
    sys.stdout = out
    m = state['m']
    if state.get('bad'):
        return 1
    mine = (C.c_uint16 * (162 * 162)).from_address(lib.emu_lcd())
    same = all(mine[y * 162 + x] == m.lcd.ram[y][x] for y in range(162) for x in range(162))
    print('%d instructions the same, %d looks, %.0f s; the display is %s' % (m.cpu.steps, a.looks, time.time() - t, 'the same' if same else 'DIFFERENT'))
    return 0 if same else 1


if __name__ == '__main__':
    sys.exit(main())
