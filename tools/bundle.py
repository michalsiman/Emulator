#!/usr/bin/env python3
"""The whole page as one HTML file that opens without a server: build/emulator.html.

    python3 tools/bundle.py
"""
import base64
import glob
import json
import os
import re

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WEB = os.path.join(ROOT, 'web')


def text(name):
    return open(os.path.join(WEB, name), encoding='utf-8').read()


def b64(name):
    return base64.b64encode(open(os.path.join(WEB, name), 'rb').read()).decode()


def main():
    names = ['emu.wasm', 'fw/firmware.json', 'fw/firmware.bin'] + sorted(os.path.relpath(f, WEB).replace(os.sep, '/') for f in glob.glob(os.path.join(WEB, 'apps', '*')))
    names += ['make/src.json', 'digital.json']
    make = sorted(f for f in os.listdir(os.path.join(WEB, 'make')) if f.endswith('.js') and f != 'build-worker.js')
    # the modules by an import map, the files (what the page would fetch) in window.FILES
    def bare(m):                                # a module in a data: URL can only import by such names
        here = 'emulator/' + m[:m.rfind('/') + 1]
        return re.sub(r"(from |import\()'\./", lambda x: x.group(1) + "'" + here, text(m))
    modules = {'emulator/' + m: 'data:text/javascript;base64,' + base64.b64encode(bare(m).encode()).decode()
               for m in ('emulator.js', 'shelf.js', 'store.js', 'audio.js', 'radio.js', 'scene.js', 'air.js', 'lang.js', 'guide.js', 'sources.js', 'sstv.js', 'digital.js') + tuple('make/' + f for f in make)}

    def joined(m):                              # a worker has no import map, and may not import from a page opened as a file
        s = text('make/' + m)
        inner = ''.join(joined(x) for x in re.findall(r"^import .* from '\./([\w-]+\.js)';", s, re.M))
        return inner + re.sub(r'^export (?=(async )?(function|const|class) )', '', re.sub(r'^import .*;\n', '', s, flags=re.M), flags=re.M)
    page = text('index.html')
    for old, new in (('href="icon.svg"', 'href="data:image/svg+xml;base64,%s"' % b64('icon.svg')),
                     ('<link rel="apple-touch-icon" href="icon.png">\n', ''),
                     ('<link rel="stylesheet" href="style.css">', '<style>\n%s</style>\n<script type="importmap">%s</script>' % (text('style.css'), json.dumps({'imports': modules}))),
                     ('<script type="module" src="app.js"></script>', '<script>window.FILES = %s;\nwindow.MAKE_WORKER = URL.createObjectURL(new Blob([%s], { type: "text/javascript" }));</script>\n<script type="module">\n%s</script>' % (json.dumps({n: b64(n) for n in names}), json.dumps(joined('build-worker.js')), bare('app.js')))):
        assert page.count(old) == 1, old
        page = page.replace(old, new)
    out = os.path.join(ROOT, 'build', 'emulator.html')
    os.makedirs(os.path.dirname(out), exist_ok=True)
    open(out, 'w', encoding='utf-8').write(page)
    print('%s, %d KB' % (out, os.path.getsize(out) // 1024))


if __name__ == '__main__':
    main()
