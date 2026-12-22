"""Refresh the built-in lists of both builds. Python 3.9+, no dependencies.

Downloads EasyList and EasyPrivacy from easylist.to, Fari List from its GitHub
repository and the malware domain list from malware-filter, each once, and
checks them with the same rules the extension uses. Only when all four pass, it
writes the same unmodified copies to extension/ and chromium/src/, and records
each version and SHA-256 in the NOTICE.md of both. Redirects are refused, and a
copy older than the one in either build is never written, nor one whose date is
not a real one or more than a day ahead.
Run before a release, or push a commit with [lists] in its message to have
GitHub Actions run it on that branch (see .github/workflows/lists.yml).
"""
from datetime import datetime, timedelta, timezone
from pathlib import Path
import hashlib
import re
import sys
import urllib.request

root = Path(__file__).resolve().parent
BUILDS = [root / 'extension', root / 'chromium' / 'src']
LISTS = {
    'EasyList': ('easylist.txt', 'https://easylist.to/easylist/easylist.txt'),
    'EasyPrivacy': ('easyprivacy.txt', 'https://easylist.to/easylist/easyprivacy.txt'),
}
FARI = ('georgian.txt', 'https://raw.githubusercontent.com/Father-Web3/fari-list/main/fari-list.txt')
MALWARE = ('malware.txt', 'https://malware-filter.gitlab.io/malware-filter/urlhaus-filter-domains-online.txt')
# The same pattern as Engine.domain in the extension.
DOMAIN = re.compile(r'^(?=.{1,253}$)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$')
IPV4 = re.compile(r'^(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)$')
LICENCE = re.compile(r'^! Licen[cs]e: https://easylist\.to/pages/licence\.html\s*$', re.M)
LIMIT = 8_000_000
START, END = '<!-- built-in lists -->', '<!-- /built-in lists -->'


class NoRedirect(urllib.request.HTTPRedirectHandler):
    """A list must come from its own address, not wherever it redirects."""
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        raise SystemExit(f'{req.full_url}: redirected to {newurl}, refusing')


OPENER = urllib.request.build_opener(NoRedirect)
FARI_VERSION = re.compile(r'^! Version: (\d{4}\.\d{2}\.\d{2}(?:\.\d{1,4})?)\s*$', re.M)
UPDATED = re.compile(r'^#\s*Updated:\s*(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z)\s*$', re.M)


def fetch(url):
    request = urllib.request.Request(url, headers={'User-Agent': 'FariGuard-list-refresh'})
    with OPENER.open(request, timeout=60) as response:
        if response.status != 200:
            raise SystemExit(f'{url}: HTTP {response.status}')
        data = response.read(LIMIT + 1)
    if len(data) > LIMIT:
        raise SystemExit(f'{url}: larger than {LIMIT} bytes')
    return data


def now():
    return datetime.now(timezone.utc)


def dated(text, form):
    """Whether this is a real date, at most a day ahead: a later one would
    make every newer copy look old."""
    try:
        return datetime.strptime(text, form).replace(tzinfo=timezone.utc) <= now() + timedelta(days=1)
    except ValueError:
        return False


def check(name, data):
    text = data.decode('utf-8')
    head = text[:4000]
    version = re.search(r'^! Version: (\d{12})\s*$', head, re.M)
    problems = [message for ok, message in (
        (re.search(rf'^! Title: {re.escape(name)}\s*$', head, re.M) is not None, 'title line missing or different'),
        (version is not None, 'version line missing'),
        (version is None or dated(version.group(1), '%Y%m%d%H%M'), 'version is not a real date, or is ahead of now'),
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


def check_fari(data):
    """The same checks as Feeds in the extension, which knows this list by its
    name in the title and its homepage. Returns its version, YYYY.MM.DD.N."""
    text = data.decode('utf-8')
    head = text[:4000]
    version = FARI_VERSION.search(head)
    filters = [line for line in text.splitlines() if line.strip() and not line.startswith(('!', '['))]
    problems = [message for ok, message in (
        (re.search(r'^! Title: .*\bFari List\b', head, re.M) is not None, 'title line missing or different'),
        (re.search(r'^! Homepage: https://github\.com/Father-Web3/fari-list/?\s*$', head, re.M) is not None,
         'homepage line missing or different'),
        (version is not None, 'version line missing or not in YYYY.MM.DD.N form'),
        (version is None or dated(version.group(1)[:10], '%Y.%m.%d'), 'version is not a real date, or is ahead of now'),
        (re.search(r'^! Licen[cs]e: GPL-3\.0\s*$', head, re.M) is not None, 'licence line changed'),
        ('<html' not in head.lower(), 'looks like a web page'),
        (len(data) >= 2000, 'smaller than expected'),
        (len(filters) >= 20, 'fewer than 20 filters'),
    ) if not ok]
    if problems:
        raise SystemExit('Fari List: ' + '; '.join(problems))
    return version.group(1)


def order(version):
    """2026.12.22.10 is newer than 2026.12.22.9."""
    return [int(part) for part in version.split('.')] if version else []


def check_malware(data):
    text = data.decode('utf-8')
    header = [line for line in text.splitlines()[:30] if line.startswith('#')]
    entries = [line.strip() for line in text.splitlines() if line.strip() and not line.startswith('#')]
    valid = [line for line in entries if DOMAIN.match(line) or IPV4.match(line)]
    # The same checks as Feeds.readMalware in the extension.
    match = UPDATED.search(text[:2000])
    updated = match.group(1) if match else ''
    problems = [message for ok, message in (
        (re.search(r'^# Title: .*Malicious', text[:2000], re.M) is not None, 'title does not name the Malicious URL Blocklist'),
        (any('urlhaus' in line.lower() for line in header), 'header does not name URLhaus'),
        (bool(updated), 'updated line missing or not in YYYY-MM-DDTHH:MM:SSZ form'),
        (not updated or dated(updated, '%Y-%m-%dT%H:%M:%SZ'), 'updated line is not a real date, or is ahead of now'),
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
    version, digest = entries['Fari List']
    lines += ['', f'{FARI[0]} is an unmodified copy of Fari List, version {version}, from {FARI[1]}. SHA-256 {digest}. '
              'Fari List is by the author of Fari Guard and published under GPL-3.0, see https://github.com/Father-Web3/fari-list.']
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


def current(file, pattern, key=str):
    """The version or update time of the newest copy the builds hold, or ''."""
    found = ['']
    for src in BUILDS:
        if (src / file).exists():
            match = re.search(pattern, (src / file).read_text()[:4000], re.M)
            found.append(match.group(1) if match else '')
    return max(found, key=key)


def main():
    # Download and check everything first. Nothing is written unless every
    # list passes, so a failure never leaves a mix of old and new files.
    entries, staged = {}, {}
    for name, (file, url) in LISTS.items():
        data = fetch(url)
        version = check(name, data)
        shipped = current(file, r'^! Version: (\d{12})\s*$')
        if shipped and version < shipped:
            raise SystemExit(f'{name}: download {version} is older than the shipped {shipped}')
        staged[file] = data
        entries[name] = (version, hashlib.sha256(data).hexdigest())
        print(f'{name} {version} {len(data)} bytes {entries[name][1]}')
    data = fetch(FARI[1])
    version = check_fari(data)
    shipped = current(FARI[0], FARI_VERSION.pattern, order)
    if order(version) < order(shipped):
        raise SystemExit(f'Fari List: download {version} is older than the shipped {shipped}')
    staged[FARI[0]] = data
    entries['Fari List'] = (version, hashlib.sha256(data).hexdigest())
    print(f'Fari List {version} {len(data)} bytes {entries["Fari List"][1]}')
    data = fetch(MALWARE[1])
    updated, count = check_malware(data)
    shipped = current(MALWARE[0], UPDATED.pattern)
    if shipped and updated < shipped:
        raise SystemExit(f'Malware list: download {updated} is older than the shipped {shipped}')
    staged[MALWARE[0]] = data
    entries['malware'] = (updated, hashlib.sha256(data).hexdigest(), count)
    print(f'Malware list {updated} {count} domains {len(data)} bytes')
    block = notice(entries)
    for src in BUILDS:
        for file, data in staged.items():
            (src / file).write_bytes(data)
        path = src / 'NOTICE.md'
        text = path.read_text()
        if START in text:
            text = re.sub(re.escape(START) + r'.*?' + re.escape(END), lambda _: block, text, flags=re.S)
        else:
            text = text.rstrip('\n') + '\n\n' + block + '\n'
        path.write_text(text)


if __name__ == '__main__':
    sys.exit(main())
