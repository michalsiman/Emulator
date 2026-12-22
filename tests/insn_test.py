#!/usr/bin/env python3
"""Each instruction form of core/cpu.c against its model in pi32v2-isa, on random registers and memory.

    python3 tests/insn_test.py --isa ../pi32v2-isa [--n 60] [--seed 1]

The instruction is put into RAM with a few plain ones after it, and both sides run it (an if-block: it and what
follows). Registers, flags, sp, rets, pc and RAM must be equal. Forms the C side does not have are counted, not
failed: the emulator stops with their name if a program ever uses one.
"""
import argparse
import ctypes as C
import os
import random
import struct
import subprocess
import sys
import tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CODE, SP = 0x3000, 0x20000


class Cpu(C.Structure):
    _fields_ = [('R', C.c_uint32 * 16), ('pc', C.c_uint32), ('sp', C.c_uint32), ('rets', C.c_uint32), ('flags', C.c_uint32),
                ('icfg', C.c_uint32), ('sr', C.c_uint32 * 16), ('then', C.c_int32), ('els', C.c_int32), ('seq', C.c_uint32),
                ('steps', C.c_uint64)]


def build():
    out = os.path.join(tempfile.mkdtemp(), 'cpu.so')
    stub = out[:-3] + '.c'
    open(stub, 'w').write('#include "cpu.h"\nu32 io_read(u32 a,int n){(void)a;(void)n;return 0;}\n'
                          'void io_write(u32 a,u32 v,int n){(void)a;(void)v;(void)n;}\nchar last[200];\n#include <stdio.h>\n'
                          'void board_stopped(const char*w,u32 a,const char*x){(void)a;snprintf(last,200,"%s: %s",w,x);}\n')
    subprocess.run(['gcc', '-O1', '-shared', '-fPIC', '-I', os.path.join(ROOT, 'core'), os.path.join(ROOT, 'core', 'cpu.c'), stub,
                    '-o', out, '-lm'], check=True)
    return C.CDLL(out)


class Ram:
    def __init__(self, b):
        self.b = b

    def read(self, a, n):
        if a + n > len(self.b):
            raise RuntimeError('outside')
        return bytes(self.b[a:a + n])

    def write(self, a, d):
        if a + len(d) > len(self.b):
            raise RuntimeError('outside')
        self.b[a:a + len(d)] = d


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--isa', default=os.path.join(os.path.dirname(ROOT), 'pi32v2-isa'))
    ap.add_argument('--n', type=int, default=60)
    ap.add_argument('--seed', type=int, default=1)
    ap.add_argument('--part', default='0/1', help='K/N: only every Nth form from K on, to run N of these side by side')
    a = ap.parse_args()
    sys.path[:0] = [os.path.join(a.isa, 'tools', 'llvm'), a.isa]
    import sim
    from pi32v2isa import codec
    lib = build()
    cpu, cram = Cpu.in_dll(lib, 'cpu'), (C.c_uint8 * 0x40000).in_dll(lib, 'ram')
    stopped, last = C.c_int.in_dll(lib, 'cpu_stopped'), (C.c_char * 200).in_dll(lib, 'last')
    rnd = random.Random(a.seed)
    model = sim.CPU()
    tail = [codec.encode(model.tab.by_id('li.u8'), {'r': r, 'n': 0x40 + r}) for r in range(7)] + [bytes(2)] * 4
    ldw, stw = model.tab.by_id('ld.w'), model.tab.by_id('st.w')
    base_ram = bytearray(rnd.randbytes(0x40000))
    ok, missing, context, bad = [], [], [], []
    edge = [0, 1, 2, 31, 32, 33, 0x7FFFFFFF, 0x80000000, 0xFFFFFFFF, 0x7F800000, 0xFF800000, 0x3F800000, 0x00000001, 0x7FC00000]
    k, n = map(int, a.part.split('/'))
    for insn in model.tab.insns[k::n]:
        done = refused = 0
        miss = fail = None
        # rep's model is a test pattern, and special registers read as constants of the test run there
        if insn.id in ('idle', 'bkpt', 'syscall', 'rep', 'rep.i', 'cli.r', 'mov.r_sr', 'mov.r_sr.p', 'push.srmask.c') or 'npc' in insn.id:
            context.append(insn.id)
            continue
        for _ in range(a.n * 3):
            if done >= a.n or miss or fail:
                break
            raw = {}
            for f in insn.fields:
                w = len(insn.field_bits(f))
                raw[f] = rnd.getrandbits(w)
            code = codec.encode(insn, raw)
            got = codec.decode(model.tab, code.ljust(6, b'\0'))
            if got is None or got[0].id != insn.id:
                continue
            after = list(tail)
            if insn.id.endswith('.p'):
                b = rnd.choice((ldw, ldw, stw))
                # mostly a register the first one names too: who writes it last, and is it written at all?
                mate = rnd.choice([v & 7 for v in raw.values()] or [0]) if rnd.random() < .7 else rnd.randrange(8)
                after.insert(0, codec.encode(b, {'d': mate, 'b': rnd.randrange(8), 'n': rnd.randrange(32)}))
            blob = code + b''.join(after)
            mem = insn.id.startswith(('ld', 'st', 'rmw', 'testset')) or '.mem' in insn.id or insn.id.endswith('.p')
            pick = lambda: rnd.randrange(0x8000, 0x18000) & ~3 if mem and rnd.random() < .85 else \
                rnd.choice(edge) if rnd.random() < .3 else rnd.getrandbits(rnd.choice((8, 16, 31, 32)))
            R, flags, rets = [pick() for _ in range(16)], rnd.randrange(16), rnd.getrandbits(26) * 2
            pram = bytearray(base_ram)
            pram[CODE:CODE + len(blob)] = blob
            model.mem, model.cache = Ram(pram), {}
            model.R, model.flags, model.rets, model.sp, model.pc, model.after_then = list(R), flags, rets, SP, CODE, None
            n = 1
            if insn.block:
                op = sim.check.operands(insn, raw)
                n = 1 + op['t'] + op['e']
            C.memmove(cram, bytes(pram), len(pram))
            try:
                for k in range(n):
                    model.step()
            except (RuntimeError, KeyError, IndexError, ValueError, AttributeError, TypeError, OverflowError):
                refused += 1
                continue
            lib.cpu_reset()
            cpu.R[:], cpu.flags, cpu.rets, cpu.sp, cpu.pc = R, flags, rets, SP, CODE
            for k in range(n):
                lib.cpu_step()
            if stopped.value:
                miss = last.value.decode()
                break
            done += 1
            c = (list(cpu.R), cpu.flags, cpu.sp, cpu.rets & 0x07FFFFFE, cpu.pc & ~1)
            m = ([x & 0xFFFFFFFF for x in model.R], model.flags, model.sp, model.rets & 0x07FFFFFE, model.pc & 0xFFFFFFFE)
            cb = bytearray(cram)
            pram[SP - 4:SP] = cb[SP - 4:SP] = bytes(4)       # the models write their runner's own word there
            if c != m or cb != pram:
                where = [hex(k) for k in range(0x40000) if cb[k] != pram[k]][:6] if cb != pram else ''
                fail = '%s [%s] %s\n    before %s f%x\n    C      %s %x sp %x rets %x pc %x\n    model  %s %x sp %x rets %x pc %x %s' % (
                    insn.id, code.hex(), codec.format(insn, raw), ' '.join('%x' % x for x in R), flags,
                    ' '.join('%x' % x for x in c[0]), *c[1:], ' '.join('%x' % x for x in m[0]), *m[1:], where)
        (bad if fail else missing if miss else ok if done else context).append(fail or insn.id)
    for b in bad:
        print('DIFFERS', b)
    print('%d forms agree, %d not in the emulator, %d the models cannot run here, %d differ' % (len(ok), len(missing), len(context), len(bad)))
    if os.environ.get('LIST'):
        print('not in the emulator:', ' '.join(missing))
        print('no model here:', ' '.join(context))
    return 1 if bad else 0


if __name__ == '__main__':
    sys.exit(main())
