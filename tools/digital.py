#!/usr/bin/env python3
"""Made-up digital voice calls for the emulated radio with the receive-audio wire: P25 Phase 1, NXDN48 and DMR.
Writes web/digital.json: for each the symbols of its start, of a part that can be repeated and of its end, and the filter
that shapes them.

    python3 tools/digital.py --apps ../UV-5R-Mini-Apps        (needs numpy and gcc)

The frames are put together as tests/p25_host.py, nxdn_host.py and dmr_host.py of Open UV-5R Mini do it, from which the
functions here are adapted (see LICENSE.md). The voice is no recording and nobody's: vowels with a moving pitch, given as
harmonics. The bits for them are found by trying: the apps' own copy of mbelib (ISC) says what each choice would sound
like. The callers and groups are invented.
"""
import argparse
import base64
import ctypes
import json
import math
import os
import subprocess
import tempfile

import numpy as np

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FRAMES = 144                                    # of 20 ms: whole superframes in each system


# ---- the voice ----
class Parms(ctypes.Structure):
    _fields_ = [('w0', ctypes.c_float), ('L', ctypes.c_int), ('K', ctypes.c_int), ('Vl', ctypes.c_int * 57), ('Ml', ctypes.c_float * 57), ('log2Ml', ctypes.c_float * 57),
                ('PHIl', ctypes.c_float * 57), ('PSIl', ctypes.c_float * 57), ('gamma', ctypes.c_float), ('un', ctypes.c_int), ('repeat', ctypes.c_int)]


VOWELS = [(730, 1090, 2440), (530, 1840, 2480), (270, 2290, 3010), (570, 840, 2410), (300, 870, 2240)]     # a e i o u


def target(k):
    """frame k: pitch in Hz, and how loud each frequency is (log2 of an amplitude), or None: silence"""
    n, at = divmod(k, 28)
    if n >= len(VOWELS) or at >= 24:
        return None
    pitch = 105 * 2 ** ((n * 2 + 1.5 * math.sin(at / 24 * math.pi)) / 12)
    edge = min(1, (at + 1) / 4, (24 - at) / 5)

    def loud(f):
        a = sum(g / (1 + ((f - c) / w) ** 2) for c, g, w in zip(VOWELS[n], (1, 0.6, 0.35), (90, 120, 170)))
        return math.log2(1 + 700 * edge * (a + 0.004))
    return pitch, loud


def library(d, sources, name):
    out = os.path.join(tempfile.mkdtemp(), name + '.so')
    subprocess.run(['gcc', '-std=gnu11', '-O2', '-w', '-shared', '-fPIC', '-I', d, '-o', out] + [os.path.join(d, s) for s in sources], check=True)
    return ctypes.CDLL(out)


def number(bits):
    return int(''.join(map(str, bits)), 2)


def put(d, places, v):
    for k, p in enumerate(places):
        d[p] = v >> (len(places) - 1 - k) & 1


def find(decode, size, fields, fixed, silence, passes=3):
    """the frames' bits: one field after the other is tried through, what comes nearest to the target stays"""
    prev, frames = Parms(), []
    decode.init(prev)
    cur = Parms()
    last = [0] * size

    def far(d, k):
        ctypes.memmove(ctypes.byref(cur), ctypes.byref(prev), ctypes.sizeof(Parms))
        if decode.run((ctypes.c_char * size)(*d), cur, prev):
            return 1e9
        pitch, loud = target(k)
        hz = cur.w0 * 8000 / (2 * math.pi)
        return sum((cur.log2Ml[i] - loud(i * hz)) ** 2 for i in range(1, cur.L + 1)) / cur.L
    for k in range(FRAMES):
        t = target(k)
        if t is None:
            d = silence()
        else:
            d = list(last) if any(last) else [0] * size
            fixed(d, t[0])
            best = far(d, k)
            for _ in range(passes):
                was = best
                for places in fields:
                    keep = number([d[p] for p in places])
                    for v in range(1 << len(places)):
                        put(d, places, v)
                        f = far(d, k)
                        if f < best - 1e-9:
                            best, keep = f, v
                    put(d, places, keep)
                if was - best < 0.01:
                    break
            last = list(d)
        frames.append(list(d))
        ctypes.memmove(ctypes.byref(cur), ctypes.byref(prev), ctypes.sizeof(Parms))
        if not decode.run((ctypes.c_char * size)(*d), cur, prev):
            ctypes.memmove(ctypes.byref(prev), ctypes.byref(cur), ctypes.sizeof(Parms))
    return frames


class Decode:
    def __init__(self, lib, run, init):
        self.f, self.i = getattr(lib, run), getattr(lib, init)

    def run(self, d, cur, prev):
        return self.f(d, ctypes.byref(cur), ctypes.byref(prev))

    def init(self, p):
        a, b = Parms(), Parms()
        self.i(ctypes.byref(a), ctypes.byref(p), ctypes.byref(b))


def golay23(v):                                 # 12 bits -> 23
    r = v << 11
    for i in range(22, 10, -1):
        if r >> i & 1:
            r ^= 0xC75 << (i - 11)
    return v << 11 | r


def scramble(seed, n):                          # the words after the first are mixed with a sequence it starts
    p, out = seed, []
    for _ in range(n):
        p = (173 * p + 13849) % 65536
        out.append(p >> 15)
    return out


def bits_of(v, n):
    return [(v >> (n - 1 - i)) & 1 for i in range(n)]


AW = [0, 1] * 11 + [0, 2] + [0, 2] * 6
AX = [23, 10, 22, 9, 21, 8, 20, 7, 19, 6, 18, 5, 17, 4, 16, 3, 15, 2, 14, 1, 13, 0, 12, 10, 11, 9, 10, 8, 9, 7, 8, 6, 7, 5, 6, 4]
AY = [0, 2] * 4 + [0, 3, 0, 3] + [1, 3] * 12
AZ = [5, 3, 4, 2, 3, 1, 2, 0, 1, 13, 0, 12, 22, 11, 21, 10, 20, 9, 19, 8, 18, 7, 17, 6, 16, 5, 15, 4, 14, 3, 13, 2, 12, 1, 11, 0]


def ambe_sent(d):                               # 49 bits -> the 72 on the air
    c0 = golay23(number(d[:12]))
    w = [bits_of(c0 << 1 | bin(c0).count('1') & 1, 24)[::-1],
         [a ^ b for a, b in zip(bits_of(golay23(number(d[12:24])), 23), scramble(number(d[:12]) << 4, 23))][::-1], d[24:35][::-1], d[35:49][::-1]]
    out = []
    for i in range(36):
        out += [w[AW[i]][AX[i]], w[AY[i]][AZ[i]]]
    return out


RUN = [[(0, 23, 1), (0, 0, 0)], [(69, 1, 0), (0, 22, 0)], [(66, 2, 0), (1, 21, 1)], [(64, 3, 0), (1, 20, 0)],
       [(61, 4, 0), (2, 11, 1)], [(35, 13, 0), (2, 2, 0)], [(8, 15, 0), (0, 0, 0)], [(53, 7, 1), (0, 0, 0)]]
HAMMING = [0x7F08, 0x78E4, 0x66D2, 0x55B1]       # mbelib's checks of 15 bits


def hamming15(v):                               # 11 bits -> 15
    w = v << 4
    for k, h in enumerate(HAMMING):
        w |= (bin(w & h & 0x7FF0).count('1') & 1) << (3 - k)
    return w


def imbe_sent(d):                               # 88 bits -> the 144 on the air
    words = [bits_of(golay23(number(d[i * 12:i * 12 + 12])), 23) for i in range(4)] + [bits_of(hamming15(number(d[48 + i * 11:59 + i * 11])), 15) for i in range(3)] + [d[81:88]]
    mix = scramble(number(d[:12]) << 4, 3 * 23 + 3 * 15)
    for w in words[1:7]:
        for k in range(len(w)):
            w[k] ^= mix.pop(0)
    out = [0] * 144
    for w, runs in zip(words, RUN):
        w = list(w)
        for at, n, hi in runs:
            for _ in range(n):
                out[at * 2 + (0 if hi else 1)] = w.pop(0)
                at, hi = at + 3, not hi
    return out


def ambe(apps):
    d = os.path.join(apps, 'dmr')
    lib = library(d, ['avoice.c', 'mbe_mbelib.c', 'mbe_ambe3600x2450.c', 'mbe_ecc.c'], 'ambe')
    table = (ctypes.c_float * 120).in_dll(lib, 'AmbeW0table') if hasattr(lib, 'AmbeW0table') else None
    b0, b1 = [0, 1, 2, 3, 37, 38, 39], [4, 5, 6, 7, 35]
    fields = [[8, 9, 10, 11, 36], [12, 13, 14, 15, 16, 17, 18, 19, 40], [20, 21, 22, 23, 41, 42, 43], [24, 25, 26, 27, 44], [28, 29, 30, 45], [31, 32, 33, 46], [34, 47, 48]]

    def pitch(d, hz):
        want = hz / 8000
        put(d, b0, min(range(120), key=lambda b: abs((table[b] if table else 2 ** ((b + 195.626) / -45.368)) - want)))
        put(d, b1, 0)                           # voiced all the way up

    def silence():
        d = [0] * 49
        put(d, b0, 124)
        return d
    got = find(Decode(lib, 'mbe_decodeAmbe2450Parms', 'mbe_initMbeParms'), 49, fields, pitch, silence, 2)
    sent = [ambe_sent(d) for d in got]
    room = (ctypes.c_uint64 * 600)()
    lib.AVOICE_Reset(room)
    return sent, listen(lib.AVOICE_Frame, sent, 'AMBE')


def imbe(apps):
    d = os.path.join(apps, 'p25')
    lib = library(d, ['voice.c', 'mbe_mbelib.c', 'mbe_imbe7200x4400.c', 'mbe_ecc.c'], 'imbe')
    # each bit alone: the numbers are straight ones, and which bit is whose depends on the pitch
    fields = [[k] for k in range(6, 85)] + [[k, k + 1] for k in range(6, 84)] + [[6, 7, 8], [24, 25, 36, 37]]
    voiced = {}

    def pitch(d, hz):
        b = max(0, min(207, round(2 * 8000 / hz - 39.5)))
        put(d, [0, 1, 2, 3, 4, 5, 85, 86], b)
        d[87] = 0
        if b not in voiced:                     # which bits say that a band is voiced: those that change Vl
            a, n, base = Parms(), Parms(), [0] * 88
            Decode(lib, 'mbe_decodeImbe4400Parms', 'mbe_initMbeParms').init(n)
            put(base, [0, 1, 2, 3, 4, 5, 85, 86], b)
            hits = []
            for k in range(6, 85):
                base[k] = 1
                lib.mbe_decodeImbe4400Parms((ctypes.c_char * 88)(*base), ctypes.byref(a), ctypes.byref(n))
                if any(a.Vl[i] for i in range(1, a.L + 1)):
                    hits.append(k)
                base[k] = 0
            voiced[b] = hits
        for k in voiced[b]:
            d[k] = 1

    class Voiced(Decode):
        def run(self, d, cur, prev):            # a band that is not voiced is no answer
            r = Decode.run(self, d, cur, prev)
            return r or not all(cur.Vl[i] for i in range(1, cur.L + 1)) and self.strict
        strict = True
    dec = Voiced(lib, 'mbe_decodeImbe4400Parms', 'mbe_initMbeParms')

    def silence():                              # the quietest there is
        return bits_of(0x04, 6) + [0] * 82
    got = find(dec, 88, fields, pitch, silence, 3)
    sent = [imbe_sent(d) for d in got]
    room = (ctypes.c_uint64 * 600)()
    lib.VOICE_Reset(room)
    return sent, listen(lib.VOICE_Frame, sent, 'IMBE')


def octets(bits):
    return bytes(number(bits[i:i + 8]) for i in range(0, len(bits), 8))


def listen(frame, sent, name):                  # through the apps' own decoder: no errors, and what it sounds like
    pcm, errors = [], 0
    for f in sent:
        out = (ctypes.c_int16 * 160)()
        errors += frame(octets(f), out)
        pcm += list(out)
    x = np.array(pcm, float)
    print('%s: %d frames, %d errors, r.m.s. %.0f, peak %.0f' % (name, len(sent), errors, x.std(), abs(x).max()))
    assert errors == 0
    return x


# ---- P25 ----
def crc_bch(nac, duid):
    v = nac << 4 | duid
    r = v << 47
    for i in range(62, 46, -1):
        if r >> i & 1:
            r ^= 0o6331141367235453 << (i - 47)
    return (v << 47 | r) << 1


GF = [1]
for _ in range(62):
    GF.append(GF[-1] << 1 ^ (0x43 if GF[-1] & 32 else 0))


def gf(a, b):
    return GF[(GF.index(a) + GF.index(b)) % 63] if a and b else 0


def reed_solomon(words, checks):                # over GF(64), as the link control has it
    g = [1]
    for i in range(1, checks + 1):
        g = [a ^ gf(b, GF[i]) for a, b in zip(g + [0], [0] + g)]
    reg = [0] * checks
    for w in words:
        f = w ^ reg[0]
        reg = [a ^ gf(f, b) for a, b in zip(reg[1:] + [0], g[1:])]
    return words + reg


def ten(v):                                     # Hamming (10,6)
    h = [14, 13, 11, 7, 3, 12]
    c = 0
    for i in range(6):
        if v >> (5 - i) & 1:
            c ^= h[i]
    return bits_of(v << 4 | c, 10)


P25_LEVEL = {1: 3, 0: 1, 2: -1, 3: -3}


def p25_frame(duid, bits, nac=0x293):
    bits = bits_of(0x5575F5FF77FF, 48) + bits_of(crc_bch(nac, duid), 64) + bits
    d, out, k = [number(bits[i:i + 2]) for i in range(0, len(bits), 2)], [], 0
    while k < len(d):
        if len(out) % 36 == 35:
            out.append(2)
        else:
            out.append(d[k])
            k += 1
    while len(out) % 36:
        out.append(2 if len(out) % 36 == 35 else 0)
    return [P25_LEVEL[x] for x in out]


def ldu(duid, words, voice):
    body, w = [], iter(words)
    for v in range(9):
        body += voice[v]
        if 1 <= v <= 6:
            body += sum((ten(next(w)) for _ in range(4)), [])
        if v == 7:
            body += [0] * 32                    # low speed data: none
    return p25_frame(duid, body)


def p25(voice, src=1234567, group=1):
    lc = [0, 0, 0, 0, group >> 8, group & 255, src >> 16, src >> 8 & 255, src & 255]
    es = [0] * 9 + [0x80, 0, 0]                 # not encrypted
    six = lambda b: [number(sum((bits_of(x, 8) for x in b), [])[i:i + 6]) for i in range(0, len(b) * 8, 6)]
    loop = []
    for k in range(0, FRAMES, 18):
        loop += ldu(5, reed_solomon(six(lc), 12), voice[k:k + 9]) + ldu(10, reed_solomon(six(es), 8), voice[k + 9:k + 18])
    return [3, -3] * 60, loop, p25_frame(3, []) * 3


# ---- NXDN ----
SCR = bytes.fromhex('00000082A0888A00A2A8828A820220088A20AAA28208228AAA08288828280 00A02822028822AAA202280A88A08A0AA02'.replace(' ', ''))
PUNCT = [5, 11, 17, 23, 29, 35, 41, 47, 53, 59, 65, 71]
NX_LEVEL = {(0, 1): 3, (0, 0): 1, (1, 0): -1, (1, 1): -3}


def sacch(sr, ran, part):
    data = bits_of(sr, 2) + bits_of(ran, 6) + part
    c = 0x3F
    for x in data:
        top = c >> 5 & 1
        c = c << 1 & 0x3F
        if x ^ top:
            c ^= 0x27
    d1 = d2 = d3 = d4 = 0
    coded = []
    for d in data + bits_of(c, 6) + [0] * 4:
        coded += [d ^ d3 ^ d4, d ^ d1 ^ d2 ^ d4]
        d4, d3, d2, d1 = d3, d2, d1, d
    kept, out = [c for i, c in enumerate(coded) if i not in PUNCT], [0] * 60
    for i in range(60):
        out[(i % 12) * 5 + i // 12] = kept[i]
    return out


def nxdn(voice, ran=1, src=1001, dst=100):
    word = 1 << 6 | 3 << 2 | 1 << 1             # a voice call's frame, from the base
    word |= (word >> 7 ^ word >> 6 ^ word >> 5 ^ word >> 4) & 1
    lich = sum(([b, 1] for b in bits_of(word, 8)), [])
    l3 = sum((bits_of(x, 8) for x in [1, 0, 0, src >> 8, src & 255, dst >> 8, dst & 255, 0, 0]), [])
    loop = []
    for k in range(FRAMES // 4):
        part = k % 4
        bits = bits_of(0xCDF59, 20) + lich + sacch(3 - part, ran, l3[part * 18:part * 18 + 18]) + sum(voice[k * 4:k * 4 + 4], [])
        bits = sum((bits_of(a ^ b, 8) for a, b in zip(octets(bits), SCR)), [])
        loop += [NX_LEVEL[(bits[2 * i], bits[2 * i + 1])] for i in range(192)]
    return [3, -3] * 40, loop, [1, -1] * 40


# ---- DMR ----
SYNC = {k: sum((bits_of(x, 8) for x in bytes.fromhex(v)), []) for k, v in (('voice', '755FD7DF75F7'), ('data', 'DFF57D75DF5D'))}
H15 = [[0, 1, 2, 3, 5, 7, 8], [1, 2, 3, 4, 6, 8, 9], [2, 3, 4, 5, 7, 9, 10], [0, 1, 2, 4, 6, 7, 10]]
H13 = [[0, 1, 3, 5, 6], [0, 1, 2, 4, 6, 7], [0, 1, 2, 3, 5, 7, 8], [0, 2, 4, 5, 8]]
H16 = H15 + [[0, 2, 5, 6, 8, 9, 10]]
H7 = [[0, 1, 2], [1, 2, 3], [0, 1, 3]]
QR = [0x0273, 0x04E5, 0x09C9, 0x11E2, 0x21B7, 0x411E, 0x804F]


def par(d, eqs):
    return [sum(d[i] for i in e) & 1 for e in eqs]


def slot_type(cc, kind):
    v = cc << 4 | kind
    r = v << 11
    for i in range(18, 10, -1):
        if r >> i & 1:
            r ^= 0xC75 << (i - 11)
    return bits_of(v << 12 | r << 1 | (bin(v).count('1') + bin(r).count('1')) & 1, 20)


def bptc(d96):
    it, rows, m = iter(d96), [], [0] * 196
    for r in range(9):
        row = [0] * 11
        for c in range(0 if r else 3, 11):
            row[c] = next(it)
        rows.append(row + par(row, H15))
    for c in range(15):
        col = [rows[r][c] for r in range(9)]
        for r, b in enumerate(col + par(col, H13)):
            m[1 + r * 15 + c] = b
    raw = [0] * 196
    for a in range(196):
        raw[a * 181 % 196] = m[a]
    return raw


def gmul(a, b):
    r = 0
    while b:
        if b & 1:
            r ^= a
        a = a << 1 ^ (0x11D if a & 0x80 else 0)
        b >>= 1
    return r


def full_lc(lc, mask):
    reg = [0, 0, 0]
    for x in lc:
        f = x ^ reg[0]
        reg = [reg[1] ^ gmul(f, 14), reg[2] ^ gmul(f, 56), gmul(f, 64)]
    return sum((bits_of(x, 8) for x in lc + [p ^ mask for p in reg]), [])


def data_burst(cc, kind, d96):
    info, st = bptc(d96), slot_type(cc, kind)
    return info[:98] + st[:10] + SYNC['data'] + st[10:] + info[98:]


def emb_pieces(lc):
    crc, b, g, n = sum(lc) % 31, sum((bits_of(x, 8) for x in lc), []), [], 0
    for r in range(7):
        k = 11 if r < 2 else 10
        row = b[n:n + k] + ([crc >> (6 - r) & 1] if r >= 2 else [])
        n += k
        g.append(row + par(row, H16))
    g.append([sum(g[r][c] for r in range(7)) & 1 for c in range(16)])
    flat = sum(g, [])
    raw = [flat[127 if a == 127 else a * 16 % 127] for a in range(128)]
    return [raw[i * 32:i * 32 + 32] for i in range(4)]


def alias(name):                                # the talker's name, in four pieces of 7 octets
    b = bits_of(0, 2) + bits_of(len(name), 5) + sum((bits_of(ord(c), 7) for c in name), [])
    b += [0] * (224 - len(b))
    return [list(octets(b[p * 56:p * 56 + 56])) for p in range(4)]


def dmr(voice, src=1234567, dst=9, cc=1, name='EMULATOR TEST'):
    lc = [0, 0, 0, 0, dst >> 8, dst & 255, src >> 16, src >> 8 & 255, src & 255]
    order = sum(([lc, [4 + p, 0] + a] for p, a in enumerate(alias(name))), [])
    loop, k = [], 0
    for part in order:
        pieces = emb_pieces(part)
        for b in range(6):
            f = sum(voice[k:k + 3], [])
            k += 3
            if b == 0:
                mid = SYNC['voice']
            else:
                v = cc << 3 | [1, 3, 3, 2, 0][b - 1]
                w = 0
                for i in range(7):
                    if v >> i & 1:
                        w ^= QR[i]
                e = bits_of(w, 16)
                mid = e[:8] + (pieces[b - 1] if b <= 4 else [0] * 32) + e[8:]
            loop.append(f[:108] + mid + f[108:])
    idle = data_burst(cc, 9, sum((bits_of(x * 37 & 255, 8) for x in range(1, 13)), []))

    def air(bursts):                            # a base station's two time slots, the second with nothing in it
        out = []
        for one in bursts:
            for slot, b in ((0, one), (1, idle)):
                t, c = [1, slot, 0, 0], [0, 1] * 12
                for p, v in zip((0, 4, 8, 12, 14, 18, 22), t + par(t, H7)):
                    c[p] = v
                out += [NX_LEVEL[(x[i], x[i + 1])] for x in (c, b) for i in range(0, len(x), 2)]
        return out
    return air([idle] * 4 + [data_burst(cc, 1, full_lc(lc, 0x96))] * 2), air(loop), air([data_burst(cc, 2, full_lc(lc, 0x99))] + [idle] * 4)


# ---- shaping, and the file ----
def low_pass(n, cut):                           # Hamming's window; cut in Hz of 24 000
    t = np.arange(n) - (n - 1) / 2
    h = np.sinc(2 * cut / 24000 * t) * np.hamming(n)
    return h / h.sum()


def root_cosine(sps, a=0.2, span=8):
    t = np.arange(-span * sps, span * sps + 1) / sps
    h = np.empty(len(t))
    for i, x in enumerate(t):
        if x == 0:
            h[i] = 1 - a + 4 * a / math.pi
        elif abs(abs(4 * a * x) - 1) < 1e-9:
            h[i] = a / math.sqrt(2) * ((1 + 2 / math.pi) * math.sin(math.pi / (4 * a)) + (1 - 2 / math.pi) * math.cos(math.pi / (4 * a)))
        else:
            h[i] = (math.sin(math.pi * x * (1 - a)) + 4 * a * x * math.cos(math.pi * x * (1 + a))) / (math.pi * x * (1 - (4 * a * x) ** 2))
    return h / h.sum()


def packed(levels):                             # four symbols an octet
    s = [(x + 3) // 2 for x in levels]
    s += [0] * (-len(s) % 4)
    return base64.b64encode(bytes(s[i] << 6 | s[i + 1] << 4 | s[i + 2] << 2 | s[i + 3] for i in range(0, len(s), 4))).decode()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--apps', required=True)
    ap.add_argument('--wav', help='a folder for what the voices sound like')
    a = ap.parse_args()
    (half, x), (full, y) = ambe(a.apps), imbe(a.apps)
    if a.wav:
        import wave
        for name, pcm in (('ambe', x), ('imbe', y)):
            with wave.open(os.path.join(a.wav, name + '.wav'), 'wb') as w:
                w.setnchannels(1), w.setsampwidth(2), w.setframerate(8000)
                w.writeframes(np.clip(pcm, -32768, 32767).astype('<i2').tobytes())
    out = {}
    for name, parts, sps, taps, loud in (('p25', p25(full), 5, low_pass(41, 2600), 1920), ('nxdn48', nxdn(half), 10, low_pass(81, 1300), 2400),
                                         ('dmr', dmr(half), 5, root_cosine(5), 2400)):
        out[name] = {'sps': sps, 'loud': loud, 'taps': [round(float(t), 6) for t in taps], 'parts': [[len(p), packed(p)] for p in parts]}
    f = os.path.join(ROOT, 'web', 'digital.json')
    json.dump(out, open(f, 'w'), indent=1)
    print('%s, %d KB' % (f, os.path.getsize(f) // 1024))


if __name__ == '__main__':
    main()
