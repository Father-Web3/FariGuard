"""Prepares one GitHub release for both builds. Used by release.yml, after
build.py and chromium/build.js:

  python3 .github/release-notes.py release

Writes notes.md, version.txt and SHA256SUMS (both ZIPs) to that folder. Stops
when the two builds carry different versions, or when either changelog has no
dated section for this one. What both changelogs say word for word is listed
once.
"""
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
FIREFOX, CHROMIUM = 'extension/manifest.json', 'chromium/src/manifest.json'


def section(path, version):
    """The entries of a version: list items and paragraphs, in order."""
    log = (ROOT / path).read_text()
    match = re.search(rf'^## {re.escape(version)}(?![\d.])([^\n]*)\n(.*?)(?=^## |\Z)', log, re.S | re.M)
    if not match or not re.search(r'\d{4}', match.group(1)):
        raise SystemExit(f'{path} needs a dated section for {version}')
    return [entry.strip() for entry in re.split(r'\n(?=- )|\n\s*\n', match.group(2)) if entry.strip()]


def listed(entries):
    """Entries as Markdown: list items together, paragraphs apart."""
    out = ''
    for entry in entries:
        out += ('\n' if out and entry.startswith('- ') and out.rsplit('\n', 1)[-1].startswith(('- ', '  ')) else '\n\n' if out else '') + entry
    return out


def main(folder):
    version, other = (json.loads((ROOT / path).read_text())['version'] for path in (FIREFOX, CHROMIUM))
    if version != other:
        raise SystemExit(f'Both builds go out in one release and need one version: {FIREFOX} has {version}, {CHROMIUM} has {other}')
    oldest = json.loads((ROOT / CHROMIUM).read_text())['minimum_chrome_version']
    firefox = json.loads((ROOT / FIREFOX).read_text())['browser_specific_settings']['gecko']['strict_min_version'].split('.')[0]
    ours, theirs = section('CHANGELOG.md', version), section('chromium/CHANGELOG.md', version)
    parts = [('Changes', [e for e in ours if e in theirs]), ('Only in Firefox', [e for e in ours if e not in theirs]),
             ('Only in Chrome and Edge', [e for e in theirs if e not in ours])]
    sums = [(ROOT / path).read_text().strip() for path in ('dist/SHA256SUMS', 'chromium/dist/SHA256SUMS')]
    notes = ['| Browser | File | How to install |', '| --- | --- | --- |',
             f'| Firefox {firefox} or later | `FariGuard-firefox.zip` | Keep it zipped. Open `about:debugging#/runtime/this-firefox`, choose **Load Temporary Add-on…** and pick the ZIP. |',
             f'| Chrome, Edge, Brave, Opera and Vivaldi {oldest} or later | `FariGuard-chromium.zip` | Unzip it. Open `chrome://extensions`, turn on **Developer mode**, choose **Load unpacked** and pick the folder. |',
             '', 'Once Fari Guard is in your browser’s store, install it from there and it updates itself.', '']
    for title, entries in parts:
        if entries:
            notes += [f'### {title}', '', listed(entries), '']
    notes += ['### SHA-256', '', *(f'- `{line.split()[1]}`: `{line.split()[0]}`' for line in sums), '']
    folder = Path(folder)
    folder.mkdir(exist_ok=True)
    (folder / 'notes.md').write_text('\n'.join(notes))
    (folder / 'version.txt').write_text(version)
    (folder / 'SHA256SUMS').write_text('\n'.join(sums) + '\n')
    print((folder / 'notes.md').read_text())


if __name__ == '__main__':
    main(sys.argv[1])
