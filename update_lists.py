"""Refresh the built-in lists. Python 3.9+, no dependencies.

Downloads EasyList and EasyPrivacy from easylist.to and the malware domain list
from malware-filter, checks them, writes them unmodified to extension/, and
records each version and SHA-256 in extension/NOTICE.md.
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
MALWARE = ('malware.txt', 'https://malware-filter.gitlab.io/malware-filter/urlhaus-filter-domains-online.txt')
DOMAIN = re.compile(r'^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9-]{2,63}$')
IPV4 = re.compile(r'^(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)$')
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


def check_malware(data):
    text = data.decode('utf-8')
    header = [line for line in text.splitlines()[:30] if line.startswith('#')]
    entries = [line.strip() for line in text.splitlines() if line.strip() and not line.startswith('#')]
    valid = [line for line in entries if DOMAIN.match(line) or IPV4.match(line)]
    updated = next((m.group(1).strip() for m in map(re.compile(r'^#\s*Updated:\s*(.+)$', re.I).match, header) if m), '')
    problems = [message for ok, message in (
        (any('urlhaus' in line.lower() for line in header), 'header does not name URLhaus'),
        (bool(updated), 'updated line missing'),
        ('<html' not in text[:2000].lower(), 'looks like a web page'),
        (len(valid) >= 100, 'fewer than 100 domains'),
        (len(valid) >= 0.95 * len(entries), 'too many lines that are not domains'),
    ) if not ok]
    if problems:
        print('malware header:', *header, sep='\n  ', file=sys.stderr)
        raise SystemExit('malware list: ' + '; '.join(problems))
    return updated, len(valid)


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
    if 'malware' in entries:
        updated, digest, count = entries['malware']
        lines.append('')
        lines.append(f'{MALWARE[0]} is an unmodified copy of the online domain edition of the Malicious URL Blocklist '
                     f'by malware-filter, updated {updated}, from {MALWARE[1]}, with {count} hosts. SHA-256 {digest}. '
                     'It is built from abuse.ch URLhaus data and published under CC0 1.0 and the MIT License, '
                     'see https://gitlab.com/malware-filter/urlhaus-filter#license. This project is independent of '
                     'malware-filter and abuse.ch.')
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
    data = fetch(MALWARE[1])
    updated, count = check_malware(data)
    (src / MALWARE[0]).write_bytes(data)
    entries['malware'] = (updated, hashlib.sha256(data).hexdigest(), count)
    print(f'Malware list {updated} {count} domains {len(data)} bytes')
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
