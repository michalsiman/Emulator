#!/usr/bin/env python3
"""Builds Open UV-5R Mini once for each language of its display and packs them into web/fw: English in web/fw itself,
the others in web/fw/<language>.

    python3 tools/firmware.py --open ../Open-UV5R-Mini --toolchain ../pi32v2-llvm/bin
"""
import argparse
import os
import subprocess
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
LANGUAGES = ['', 'es', 'de', 'pl', 'cs', 'ru', 'it', 'fr', 'tr']      # by the number UI_LANGUAGE has in features.mk


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--open', required=True)
    ap.add_argument('--toolchain', required=True)
    a = ap.parse_args()
    tools, source = os.path.abspath(a.toolchain), os.path.abspath(a.open)
    git = lambda *w: subprocess.run(['git', '-C', source, *w], capture_output=True, text=True, check=True).stdout.strip()
    name, commit = git('describe', '--tags'), git('rev-parse', '--short=7', 'HEAD')
    env = {k: v for k, v in os.environ.items() if k not in ('MAKEFLAGS', 'MFLAGS', 'MAKELEVEL')}      # not those of our own make
    for number, lang in enumerate(LANGUAGES):
        build = 'build/fw' + ('-' + lang if lang else '')
        # the radio says in ABOUT what its Makefile finds with git describe, which does not see every tag: so as in the releases
        r = subprocess.run(['make', '-j4', '-C', source, 'TOOLCHAIN=' + tools, 'BUILD=' + build, 'UI_LANGUAGE=%d' % number, 'FW_BUILD=' + name], capture_output=True, text=True, env=env)
        if r.returncode:
            sys.exit((r.stdout + r.stderr)[-6000:])
        subprocess.run([sys.executable, os.path.join(ROOT, 'tools', 'pack.py'), '--build', os.path.join(source, build), '--nm', os.path.join(tools, 'llvm-nm'),
                        '--name', name, '--commit', commit, '--lang', lang, '-o', os.path.join(ROOT, 'web', 'fw', lang)], check=True)


if __name__ == '__main__':
    main()
