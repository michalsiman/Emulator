#!/usr/bin/env python3
"""The whole page as one HTML file that opens without a server: build/emulator.html.

    python3 tools/bundle.py
"""
import base64
import json
import os
import re

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WEB = os.path.join(ROOT, 'web')


def text(name):
    return open(os.path.join(WEB, name), encoding='utf-8').read()


def main():
    files = {n: base64.b64encode(open(os.path.join(WEB, n), 'rb').read()).decode() for n in ('emu.wasm', 'fw/firmware.json', 'fw/firmware.bin')}
    app, n = re.subn(r"const load = async .*\n", lambda m: 'const FILES = %s;\nconst load = f => Uint8Array.from(atob(FILES[f]), c => c.charCodeAt(0));\n' % json.dumps(files), text('app.js'))
    assert n == 1
    app = re.sub(r"import .* from './emulator.js';\n", '', app)
    js = re.sub(r'^export ', '', text('emulator.js'), flags=re.M) + app
    page = text('index.html').replace('<link rel="stylesheet" href="style.css">', '<style>\n%s</style>' % text('style.css'))
    page = page.replace('<script type="module" src="app.js"></script>', '<script type="module">\n%s</script>' % js)
    out = os.path.join(ROOT, 'build', 'emulator.html')
    os.makedirs(os.path.dirname(out), exist_ok=True)
    open(out, 'w', encoding='utf-8').write(page)
    print('%s, %d KB' % (out, os.path.getsize(out) // 1024))


if __name__ == '__main__':
    main()
