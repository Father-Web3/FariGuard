"""Offline checks for update_lists.py, with made-up downloads and folders. No network."""
import contextlib
import io
import sys
import tempfile
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import update_lists as lists


def easy(name, version):
    head = f'[Adblock Plus 2.0]\n! Version: {version}\n! Title: {name}\n! Licence: https://easylist.to/pages/licence.html\n'
    return (head + ''.join(f'||ads{i}.example.org^$third-party\n' for i in range(12_000))).encode()


def fari(version):
    head = f'! Title: Fari List\n! Homepage: https://github.com/Father-Web3/fari-list\n! Version: {version}\n! License: GPL-3.0\n'
    return (head + ''.join(f'||ads{i}.example.ge^$third-party\n' for i in range(100))).encode()


def malware(updated):
    head = f'# Title: Online Malicious URL Blocklist\n# Updated: {updated}\n# Source: URLhaus\n'
    return (head + ''.join(f'bad{i}.example.net\n' for i in range(150))).encode()


def main():
    lists.now = lambda: datetime(2026, 12, 24, 12, tzinfo=timezone.utc)
    files = ['easylist.txt', 'easyprivacy.txt', 'georgian.txt', 'malware.txt']
    addresses = [url for _, url in [*lists.LISTS.values(), lists.FARI, lists.MALWARE]]
    good = [easy('EasyList', '202612220418'), easy('EasyPrivacy', '202612220423'),
            fari('2026.12.22.10'), malware('2026-12-22T00:07:50Z')]
    with tempfile.TemporaryDirectory() as folder:
        lists.BUILDS = [Path(folder) / 'firefox', Path(folder) / 'chromium']
        for src in lists.BUILDS:
            src.mkdir()
            (src / 'NOTICE.md').write_text(f'# {src.name}\n\n{lists.START}\nold\n{lists.END}\n')
        state = lambda: [(src / name).read_bytes() for src in lists.BUILDS for name in [*files, 'NOTICE.md']]

        def run(downloads):
            asked = []
            lists.fetch = lambda url: asked.append(url) or downloads[addresses.index(url)]
            with contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
                lists.main()
            return asked

        assert sorted(run(good)) == sorted(addresses), 'each list is downloaded once'
        for src in lists.BUILDS:
            assert [(src / name).read_bytes() for name in files] == good, src.name
            text = (src / 'NOTICE.md').read_text()
            assert text.startswith(f'# {src.name}\n') and 'old' not in text and text.count('SHA-256') == 4
            assert 'version 2026.12.22.10,' in text and 'with 150 hosts' in text

        # One bad or older download, and nothing changes in either build. The
        # newer copy counts, whichever build holds it.
        (lists.BUILDS[1] / files[0]).write_bytes(easy('EasyList', '202612230000'))
        (lists.BUILDS[0] / files[2]).write_bytes(fari('2026.12.22.11'))
        before = state()
        newer = [easy('EasyList', '202612240000'), good[1], fari('2026.12.22.12'), malware('2026-12-23T00:00:00Z')]
        for place, data in [(0, good[0]), (0, b'<html>Sorry</html>'), (0, newer[0].replace(b'Licence', b'Terms')),
                            (1, easy('EasyPrivacy', '202612220422')), (2, good[2]), (2, fari('next')),
                            (3, malware('2026-12-21T00:00:00Z')), (3, malware('today')),
                            # More than a day ahead, and days that don't exist.
                            *((i, easy(name, version)) for i, name in enumerate(lists.LISTS)
                              for version in ('206212220400', '202612251201', '202613010000', '202702300000', '202612242400')),
                            *((2, fari(version)) for version in ('2062.12.22.4', '2026.12.26.1', '2026.13.01.1', '2027.02.30')),
                            *((3, malware(time)) for time in ('2062-12-22T00:00:00Z', '2026-12-25T12:00:01Z',
                                                              '2026-13-01T00:00:00Z', '2026-12-24T25:00:00Z'))]:
            try:
                run([data if i == place else entry for i, entry in enumerate(newer)])
            except SystemExit:
                assert state() == before, (place, data[:60])
            else:
                raise AssertionError(f'accepted {data[:60]}')
        run(newer)
        # Up to a day ahead is fine: publishers live in other time zones.
        newer = [easy('EasyList', '202612251200'), easy('EasyPrivacy', '202612251200'), fari('2026.12.25.1'), malware('2026-12-25T12:00:00Z')]
        run(newer)
        assert [(src / name).read_bytes() for src in lists.BUILDS for name in files] == newer * 2
    print('List refresh checks passed')


if __name__ == '__main__':
    main()
