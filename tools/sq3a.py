#!/usr/bin/env python3
"""Builds the other firmware of the page, the fork SQ3A Edition by Artur SQ3A, into web/sq3a: the image, the headers that
the page builds apps from source with, and the mini apps. The apps are built again for it: from a certain number on, the
functions its system gives to apps are not those of Open UV-5R Mini.

    git clone -b v2.1.5 https://github.com/kosonowski/Open-UV5R-Mini-SQ3A ../sq3a
    python3 tools/sq3a.py --fork ../sq3a --open ../Open-UV5R-Mini --apps ../UV-5R-Mini-Apps[,../another] --llvm ../pi32v2-llvm

The fork needs JieLi's libraries in build/sdk, as Open UV-5R Mini does.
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
OUT = os.path.join(ROOT, 'web', 'sq3a')
# Its battery and signal meter are in the image already. The repeater list has data of a third party, so it is left out.
SKIP = 'battery,meter,repeaters,localization'


def functions(source):
    words = (line.split('#')[0].split() for line in open(os.path.join(source, 'src/module/modules.def'), encoding='utf-8'))
    return [w[1] for w in words if w and w[0] == 'fn']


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


def main():
    ap = argparse.ArgumentParser()
    for a in ('fork', 'open', 'apps', 'llvm'):
        ap.add_argument('--' + a, required=True)
    a = ap.parse_args()
    fork, llvm = os.path.abspath(a.fork), os.path.abspath(a.llvm)
    run = lambda *w, **k: subprocess.run(w, check=True, **k)
    git = lambda *w: run('git', '-C', fork, *w, capture_output=True, text=True).stdout.strip()
    env = {k: v for k, v in os.environ.items() if k not in ('MAKEFLAGS', 'MFLAGS', 'MAKELEVEL')}
    if not os.path.isdir(os.path.join(fork, 'build', 'sdk')):
        sys.exit('no build/sdk in ' + fork)
    run('make', '-j4', '-C', fork, 'TOOLCHAIN=' + os.path.join(llvm, 'bin'), 'BUILD=build/fw', stdout=subprocess.DEVNULL, env=env)
    run(sys.executable, os.path.join(ROOT, 'tools', 'pack.py'), '--build', os.path.join(fork, 'build/fw'), '--nm', os.path.join(llvm, 'bin/llvm-nm'),
        '--name', git('describe', '--tags'), '--commit', git('rev-parse', '--short=7', 'HEAD'), '-o', OUT)
    at = os.path.join(OUT, 'firmware.json')
    pack, ours, theirs = json.load(open(at)), functions(fork), functions(a.open)
    # A built app says how many functions it needs. One for Open UV-5R Mini works here when it is no more than these; the
    # builder of either page always says all of them.
    pack['common'] = next((k for k, (x, y) in enumerate(zip(ours, theirs)) if x != y), min(len(ours), len(theirs)))
    pack['functions'] = len(ours)
    pack['names'] = names(fork)
    json.dump(pack, open(at, 'w'), indent=0)
    run('node', os.path.join(ROOT, 'tools', 'builder.mjs'), '--open', fork, '--builder', os.path.abspath(a.open), '--sources', os.path.join(OUT, 'src.json'))

    spec = importlib.util.spec_from_file_location('mksite', os.path.join(fork, 'web/tools/mksite.py'))
    sys.path.insert(0, os.path.join(fork, 'web/tools'))
    mksite = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mksite)
    shutil.rmtree(os.path.join(OUT, 'apps'), ignore_errors=True)
    with tempfile.TemporaryDirectory() as tmp:
        own = os.path.join(tmp, 'apps')         # its own apps, with the two files that its page generates
        shutil.copytree(os.path.join(fork, 'apps/sq3a'), own)
        for f in ('palette.h', 'theme_rules.h'):
            open(os.path.join(own, 'skins', f), 'w', encoding='utf-8').write(mksite.app_source(mksite.SKINS, f))
        # some apps use what only Open UV-5R Mini has: apps.mjs says which, and they are not offered
        subprocess.run(['node', os.path.join(ROOT, 'tools', 'apps.mjs'), '--apps', a.apps + ',' + own, '--open', fork, '--llvm', llvm,
                        '--out', os.path.join(OUT, 'apps'), '--skip', SKIP])
    print('%d functions in common, %d apps' % (pack['common'], len(json.load(open(os.path.join(OUT, 'apps', 'index.json'))))))


if __name__ == '__main__':
    main()
