#!/usr/bin/env python3
"""The forks of Open UV-5R Mini that the page has, and whether there is something newer (.github/workflows/forks.yml).

    python3 tools/forks.py newest [KIND]     a line of JSON: those with something newer than web/<kind>, to build
    python3 tools/forks.py here [KIND]       the same for the versions that are here, to build them again
    python3 tools/forks.py docs KIND NAME COMMIT     README.md and THIRD-PARTY.md name the version that is in web/<kind>;
                                             NAME and COMMIT: what they say now

SQ3A Edition, Bandit and Hacked Edition have releases: the newest tag counts. DitOS and Chicago simple have only a branch:
its last commit counts when it changed what the firmware is built from.
"""
import json
import os
import re
import subprocess
import sys
import tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FORKS = {
    'sq3a': {'name': 'SQ3A Edition', 'repo': 'kosonowski/Open-UV5R-Mini-SQ3A', 'tags': r'v\d+(\.\d+)+'},
    'bandit': {'name': 'Bandit', 'repo': 'cvhviz/Open-UV5R-Mini', 'tags': r'bandit-\d+(\.\d+)+'},
    'hacked': {'name': 'Hacked Edition', 'repo': 'fernandofatech/uv5r-mini-hacked', 'tags': r'hx-v\d+(\.\d+)+'},
    'ditos': {'name': 'DitOS', 'repo': 'tylr-r/DitOS', 'branch': 'rust-ui'},
    'simple': {'name': 'Chicago simple', 'repo': 'Chicago-Offline/Open-UV5R-Mini', 'branch': 'simple'},
}
BUILT_FROM = ['src', 'rust', 'assets', 'Makefile', 'features.mk', 'sources.mk', 'tools/modstamp.py', 'tools/api.baseline', ':!*.md']


def git(*w):
    return subprocess.run(['git', *w], capture_output=True, text=True, check=True).stdout.strip()


def here(kind):
    return json.load(open(os.path.join(ROOT, 'web', kind, 'firmware.json')))


def numbers(tag):
    return [int(n) for n in re.findall(r'\d+', tag)]


def newest(kind):
    f, have = FORKS[kind], here(kind)
    url = 'https://github.com/' + f['repo']
    if 'tags' in f:
        tags = {}                               # tag: commit; the line with ^{} comes second and has a signed tag's own
        for line in git('ls-remote', '--tags', url).splitlines():
            commit, tag = line.split('\trefs/tags/')
            if re.fullmatch(f['tags'], tag.removesuffix('^{}')):
                tags[tag.removesuffix('^{}')] = commit
        tag = max(tags, key=numbers)
        # Bandit 1.26 is a tag on the commit of 1.25: nothing new to build
        return tag if numbers(tag) > numbers(have['name']) and not tags[tag].startswith(have['commit']) else None
    with tempfile.TemporaryDirectory() as tmp:
        git('clone', '-q', '--bare', '--filter=blob:none', '--single-branch', '-b', f['branch'], url, tmp)
        # a branch that was written anew may not have the commit that is here: then it is news as well
        try:
            changed = git('-C', tmp, 'log', '--format=%h', '%s..%s' % (have['commit'], f['branch']), '--', *BUILT_FROM)
        except subprocess.CalledProcessError:
            changed = 'all'
        return git('-C', tmp, 'rev-parse', f['branch']) if changed else None


def docs(kind, name, commit):
    now = here(kind)
    if kind not in FORKS or (name, commit) == (now['name'], now['commit']):
        return
    for file in ('README.md', 'THIRD-PARTY.md'):
        path = os.path.join(ROOT, file)
        lines = open(path, encoding='utf-8').read().split('\n')
        for k, line in enumerate(lines):
            if line.startswith('|') and FORKS[kind]['repo'].lower() in line.lower():
                lines[k] = line.replace('commit ' + commit, 'commit ' + now['commit'])
                # the version: a cell of its own in one table, before "commit" in the other
                lines[k] = lines[k].replace('| %s |' % name, '| %s |' % now['name']).replace('%s, commit %s' % (name, now['commit']), '%s, commit %s' % (now['name'], now['commit']))
        open(path, 'w', encoding='utf-8').write('\n'.join(lines))


def main():
    what, *rest = sys.argv[1:] or ['']
    if what == 'docs' and len(rest) == 3:
        docs(*rest)
        return
    if what not in ('newest', 'here') or [k for k in rest if k not in FORKS]:
        sys.exit(__doc__)
    out = []
    for kind in rest or FORKS:
        f, have = FORKS[kind], here(kind)
        ref = have['commit'] if what == 'here' else newest(kind)
        print('%s: %s (%s)%s' % (f['name'], have['name'], have['commit'], ', to build: ' + ref if ref else ', nothing newer'), file=sys.stderr)
        if ref:
            out.append({'kind': kind, 'title': f['name'], 'repo': f['repo'], 'ref': ref, 'label': ref[:7] if 'branch' in f and what == 'newest' else ref,
                        'have': have['name'], 'commit': have['commit']})
    print(json.dumps(out))


if __name__ == '__main__':
    main()
