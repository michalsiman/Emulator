#!/usr/bin/env python3
"""Builds one of the other firmwares of the page, a fork of Open UV-5R Mini, into web/<kind>: the image, the headers that
the page builds apps from source with, and the mini apps. The apps are built again for it: a fork does not give apps all
the functions of Open UV-5R Mini, or has others under the same numbers.

    git clone -b v2.1.5 https://github.com/kosonowski/Open-UV5R-Mini-SQ3A ../sq3a          SQ3A Edition by Artur SQ3A
    git clone -b bandit-1.23 https://github.com/cvhviz/Open-UV5R-Mini ../bandit            Bandit by Christopher Van Hoose
    git clone -b hx-v0.6.1 https://github.com/fernandofatech/uv5r-mini-hacked ../hacked      Hacked Edition by PU2TQF
    git clone -b rust-ui https://github.com/tylr-r/DitOS ../ditos                          DitOS by Tyler Robinson; needs --rustc too
    git clone -b simple https://github.com/Chicago-Offline/Open-UV5R-Mini ../simple        simple by Chicago Offline
    python3 tools/fork.py --kind sq3a --fork ../sq3a --open ../Open-UV5R-Mini --apps ../UV-5R-Mini-Apps[,../another] --llvm ../pi32v2-llvm

A fork needs JieLi's libraries in build/sdk, as Open UV-5R Mini does.
"""
import argparse
import importlib.util
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
# The apps that are not offered. SQ3A Edition: its battery and signal meter are in the image already, and the repeater list has
# data of a third party. Bandit: the first six are in the image already, in its own versions; the others need the transmit
# control or the encryption calls, which its author has switched off (features.mk). The others: both are in the image.
SKIP = {'sq3a': 'battery,meter,repeaters,localization',
        'bandit': 'weather,heard,zones,theme,sdr,chbook,morseapp,phare,bitchat',
        'hacked': 'weather,heard', 'ditos': 'weather,heard', 'simple': 'weather,heard'}

# Later versions of these are made for the fast clock that Open UV-5R Mini has from v1.0.28 on. A fork that does not have it: there
# DMR 2.0 does not open and P25 2.1 loses half of the voice; AUDIO LINK 2 needs
# a newer system. So it gets the ones before, from this commit of UV-5R-Mini-Apps.
OLDER = ('5582615aafc117ce649f4a037c30e190b4510acc', ['dmr', 'p25', 'audiolink'])


def functions(source):
    words = (line.split('#')[0].split() for line in open(os.path.join(source, 'src/module/modules.def'), encoding='utf-8'))
    return [w[1].split('=')[0] for w in words if w and w[0] == 'fn']


def names(source):
    """What an app is called in the Polish menu; a letter that is not ASCII is a dot."""
    s = open(os.path.join(source, 'src/ui/apps_pl.inc'), encoding='latin-1').read()
    pool = ''.join(re.findall(r'"((?:[^"\\]|\\.)*)"', s[s.index('app_locale_text[]'):s.index('app_help_pairs')]))
    titles, at = {}, 0
    for t in pool.split('\\000'):
        plain = re.sub(r'\\\d{3}', '.', t)
        titles[at] = plain
        at += len(plain) + 1
    rows = re.findall(r'\{\s*"([^"]+)",\s*[^,]+,\s*(\d+)', s[s.index('app_labels[]'):])
    return {name: titles[int(k)] for name, k in rows if int(k) in titles and titles[int(k)] != name}


def names_hacked(source):
    """The same in Portuguese and Spanish."""
    s = open(os.path.join(source, 'src/ui/lang.c'), encoding='utf-8').read()
    plain = lambda t: re.sub(r'[^ -~]|\\\d{3}', '.', t)
    return {en: [plain(pt), plain(es)] for en, pt, es in re.findall(r'\{ "([^"]+)", "([^"]+)", "([^"]+)" \}', s)}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--kind', required=True, choices=SKIP)
    for a in ('fork', 'open', 'apps', 'llvm'):
        ap.add_argument('--' + a, required=True)
    ap.add_argument('--rustc', default='rustc', help='of pi32v2-rust, for DitOS')
    a = ap.parse_args()
    out = os.path.join(ROOT, 'web', a.kind)
    fork, llvm = os.path.abspath(a.fork), os.path.abspath(a.llvm)
    run = lambda *w, **k: subprocess.run(w, check=True, **k)
    git = lambda *w: run('git', '-C', fork, *w, capture_output=True, text=True).stdout.strip()
    env = {k: v for k, v in os.environ.items() if k not in ('MAKEFLAGS', 'MFLAGS', 'MAKELEVEL')}
    if not os.path.isdir(os.path.join(fork, 'build', 'sdk')):
        sys.exit('no build/sdk in ' + fork)
    ditos = a.kind == 'ditos'
    build = 'build/rust-fw' if ditos else 'build/fw'
    run('make', '-j4', '-C', fork, 'TOOLCHAIN=' + os.path.join(llvm, 'bin'),
        *(['-f', 'rust/Makefile', 'PI_RUSTC=' + os.path.abspath(a.rustc)] if ditos else ['BUILD=' + build]), stdout=subprocess.DEVNULL, env=env)
    # these two have no releases of their own: the branch's last day
    name = git('show', '-s', '--format=%cs', 'HEAD') if a.kind in ('ditos', 'simple') else git('describe', '--tags').removeprefix('bandit-').removeprefix('hx-v')
    run(sys.executable, os.path.join(ROOT, 'tools', 'pack.py'), '--build', os.path.join(fork, build), '--nm', os.path.join(llvm, 'bin/llvm-nm'),
        '--name', name, '--commit', git('rev-parse', '--short=7', 'HEAD'), '-o', out)
    at = os.path.join(out, 'firmware.json')
    pack, ours, theirs = json.load(open(at)), functions(fork), functions(a.open)
    # A built app says how many functions it needs. One for Open UV-5R Mini works here when it is no more than these; the
    # builder of either page always says all of them.
    pack['common'] = next((k for k, (x, y) in enumerate(zip(ours, theirs)) if x != y), min(len(ours), len(theirs)))
    pack['functions'] = len(ours)
    if a.kind == 'sq3a':
        pack['names'] = names(fork)
    if a.kind == 'hacked':
        pack['menu'], pack['names'] = 'hacked', names_hacked(fork)
    if ditos:
        pack['menu'] = 'ditos'
    json.dump(pack, open(at, 'w'), indent=0)
    run('node', os.path.join(ROOT, 'tools', 'builder.mjs'), '--open', fork, '--builder', os.path.abspath(a.open), '--sources', os.path.join(out, 'src.json'))

    shutil.rmtree(os.path.join(out, 'apps'), ignore_errors=True)
    with tempfile.TemporaryDirectory() as tmp:
        folders = a.apps
        if a.kind == 'sq3a':
            own = os.path.join(tmp, 'apps')     # its own apps, with the two files that its page generates
            shutil.copytree(os.path.join(fork, 'apps/sq3a'), own)
            spec = importlib.util.spec_from_file_location('mksite', os.path.join(fork, 'web/tools/mksite.py'))
            sys.path.insert(0, os.path.join(fork, 'web/tools'))
            mksite = importlib.util.module_from_spec(spec)
            spec.loader.exec_module(mksite)
            for f in ('palette.h', 'theme_rules.h'):
                open(os.path.join(own, 'skins', f), 'w', encoding='utf-8').write(mksite.app_source(mksite.SKINS, f))
            folders += ',' + own
        older = os.path.join(tmp, 'older')
        os.mkdir(older)
        if 'wireclock' not in pack:
            for d in a.apps.split(','):
                if subprocess.run(['git', '-C', d, 'cat-file', '-e', OLDER[0]], capture_output=True).returncode == 0:
                    tar = run('git', '-C', d, 'archive', OLDER[0], *OLDER[1], capture_output=True).stdout
                    run('tar', 'x', '-C', older, input=tar)
                    break
            else:
                sys.exit('no commit %s in %s' % (OLDER[0], a.apps))
        # some apps use what only Open UV-5R Mini has: apps.mjs says which, and they are not offered
        subprocess.run(['node', os.path.join(ROOT, 'tools', 'apps.mjs'), '--apps', folders, '--open', fork, '--llvm', llvm,
                        '--out', os.path.join(out, 'apps'), '--skip', SKIP[a.kind], '--older', older])
    print('%d functions in common, %d apps' % (pack['common'], len(json.load(open(os.path.join(out, 'apps', 'index.json'))))))


if __name__ == '__main__':
    main()
