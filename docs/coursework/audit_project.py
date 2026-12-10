"""Collect read-only evidence for the coursework development history."""
import hashlib
import json
import subprocess
from datetime import date as current_date
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / '.roma-local/coursework/project-audit.json'
BASE = '0931b46'


def git(*args):
    return subprocess.run(['git', '-c', 'core.quotepath=false', *args], cwd=ROOT,
                          capture_output=True, check=True, encoding='utf-8').stdout


def is_omitted_path(name):
    """Keep Word source and result documents outside the exhaustive code register."""
    return Path(name).suffix.lower() == '.docx'


def main():
    entries = {}
    for line in git('diff', '--name-status', BASE).splitlines():
        status, name = line.split('\t', 1)
        if is_omitted_path(name):
            continue
        entries[name] = {'path': name, 'status': status, 'source': 'upstream-to-working-tree'}
    for name in git('ls-files', '--others', '--exclude-standard').splitlines():
        if is_omitted_path(name):
            continue
        entries[name] = {'path': name, 'status': 'A', 'source': 'uncommitted-new-file'}
    history_names = set(git('log', BASE+'..HEAD', '--format=', '--name-only').splitlines()) - {''}
    for name in history_names:
        if is_omitted_path(name):
            continue
        if name not in entries and not (ROOT / name).exists():
            entries[name] = {'path': name, 'status': 'D', 'source': 'intermediate-file-removed'}
    for item in entries.values():
        file = ROOT / item['path']
        if file.exists():
            data = file.read_bytes()
            item.update(bytes=len(data), sha256=hashlib.sha256(data).hexdigest())
            if b'\x00' not in data:
                try: item['lines'] = len(data.decode('utf-8-sig').splitlines())
                except UnicodeDecodeError: pass
    numstat = {}
    for line in git('diff', '--numstat', BASE).splitlines():
        added, removed, name = line.split('\t', 2)
        if is_omitted_path(name):
            continue
        numstat[name] = {'added': added, 'removed': removed}
    for name, stat in numstat.items():
        entries[name]['diff'] = stat
    commits = []
    for line in git('log', '--reverse', BASE+'..HEAD', '--date=short', '--format=%h|%ad|%s').splitlines():
        sha, date, subject = line.split('|', 2)
        commits.append({'sha': sha, 'date': date, 'subject': subject})
    result = {'date': current_date.today().isoformat(), 'base': BASE, 'head': git('rev-parse', '--short', 'HEAD').strip(),
              'remote': git('remote', 'get-url', 'origin').strip(),
              'clone': [line for line in git('reflog', '--all', '--date=iso', '--format=%h %gd %gs').splitlines()
                        if 'clone: from' in line],
              'commits': commits, 'files': sorted(entries.values(), key=lambda item:item['path'])}
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding='utf-8')
    print(json.dumps({'files':len(entries), 'commits':len(commits), 'base':BASE, 'head':result['head']},ensure_ascii=False))


if __name__ == '__main__': main()
