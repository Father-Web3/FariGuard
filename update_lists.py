"""Refresh the built-in EasyList and EasyPrivacy copies. Python 3.9+, no dependencies.

Downloads both lists from easylist.to, checks them, writes them unmodified to
extension/, and records each version and SHA-256 in extension/NOTICE.md.
Run before a release, or push a commit with [lists] in its message to have
GitHub Actions run it on that branch (see .github/workflows/lists.yml).
"""
from pathlib import Path
import hashlib
import re
import sys
import urllib.request

root = Path(__file__).resolve().parent
src = root / 'extension'
LISTS = {
    'EasyList': ('easylist.txt', 'https://easylist.to/easylist/easylist.txt'),
    'EasyPrivacy': ('easyprivacy.txt', 'https://easylist.to/easylist/easyprivacy.txt'),
}
LICENCE = re.compile(r'^! Licen[cs]e: https://easylist\.to/pages/licence\.html\s*$', re.M)
LIMIT = 8_000_000
START, END = '<!-- built-in lists -->', '<!-- /built-in lists -->'


def fetch(url):
    request = urllib.request.Request(url, headers={'User-Agent': 'FariGuard-list-refresh'})
    with urllib.request.urlopen(request, timeout=60) as response:
        if response.status != 200:
            raise SystemExit(f'{url}: HTTP {response.status}')
        data = response.read(LIMIT + 1)
    if len(data) > LIMIT:
        raise SystemExit(f'{url}: larger than {LIMIT} bytes')
    return data


def check(name, data):
    text = data.decode('utf-8')
    head = text[:4000]
    version = re.search(r'^! Version: (\d{12})\s*$', head, re.M)
    problems = [message for ok, message in (
        (f'! Title: {name}' in head, 'title line missing'),
        (version is not None, 'version line missing'),
        (LICENCE.search(head) is not None, 'licence line changed, review the new terms before shipping'),
        ('<html' not in head.lower(), 'looks like a web page'),
        (len(data) > 300_000, 'smaller than expected'),
        (text.count('\n') > 10_000, 'too few lines'),
    ) if not ok]
    if problems:
        header = [line for line in head.splitlines()[:20] if line.startswith(('!', '['))]
        print(f'{name} header:', *header, sep='\n  ', file=sys.stderr)
        raise SystemExit(f'{name}: ' + '; '.join(problems))
    return version.group(1)


def notice(entries):
    lines = [START]
    for name, (file, url) in LISTS.items():
        version, digest = entries[name]
        lines.append(f'{file} is an unmodified copy of {name}, version {version}, from {url}. SHA-256 {digest}.')
        lines.append('')
    lines.append('The EasyList authors (https://easylist.to/) publish EasyList and EasyPrivacy under a dual licence, '
                 'the GNU General Public License version 3 or later, or Creative Commons Attribution-ShareAlike 3.0 '
                 'Unported or later, see https://easylist.to/pages/licence.html. Fari Guard uses them under GPL-3.0, '
                 'see LICENSE. Each file keeps its original header. This project is independent of the EasyList authors.')
    lines.append(END)
    return '\n'.join(lines)


def main():
    entries = {}
    for name, (file, url) in LISTS.items():
        data = fetch(url)
        version = check(name, data)
        (src / file).write_bytes(data)
        entries[name] = (version, hashlib.sha256(data).hexdigest())
        print(f'{name} {version} {len(data)} bytes {entries[name][1]}')
    path = src / 'NOTICE.md'
    text = path.read_text()
    block = notice(entries)
    if START in text:
        text = re.sub(re.escape(START) + r'.*?' + re.escape(END), lambda _: block, text, flags=re.S)
    else:
        text = text.rstrip('\n') + '\n\n' + block + '\n'
    path.write_text(text)


if __name__ == '__main__':
    sys.exit(main())
