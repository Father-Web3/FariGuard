"""Offline checks for the Stage 4 comparison report. No browser or network."""
import json
import tempfile
from pathlib import Path

import compare


def row(ad, tracker, third=None, *, state='visible', links=40, marker=True, host='site.test', **extra):
    base = {'state': state, 'host': host if state == 'visible' else None, 'links': links,
            'marker': marker, 'content': True, 'status': 200, 'dom': 900, 'visible': 0,
            'answered': 60, 'adAnswered': ad, 'trackerAnswered': tracker,
            'thirdAnswered': ad + tracker + 5 if third is None else third}
    base.update(extra)
    return base


def line(site, profiles):
    return 'COMPARE ' + json.dumps({'group': 'test', 'site': site, 'order': list(profiles), 'profiles': profiles})


def build_log(entries):
    build = {'firefox': '162.0', 'shard': 0, 'settle': 8, 'fari': 'a' * 64, 'ubo': 'b' * 64, 'uboVersion': '9.9.9'}
    return '\n'.join(['COMPARE-BUILD ' + json.dumps(build)] + entries)


def write(folder, name, text):
    path = Path(folder) / name
    path.write_text(text)
    return path


def main():
    good = {'control': row(10, 4), 'fari': row(2, 1), 'fari-lists': row(1, 0), 'ubo': row(1, 1)}
    entries = [line(f's{i}.test', good) for i in range(12)]
    # FariGuard lost most links here, so it is a page to review, not a paired site.
    entries.append(line('broken.test', dict(good, fari=row(0, 0, links=2))))
    # Plain Firefox could not load this page, so it says nothing about blockers.
    entries.append(line('blocked.test', dict(good, control=row(0, 0, state='challenge-or-http'))))
    # A missing snapshot is a measurement gap, not breakage.
    entries.append(line('gap.test', dict(good, ubo={'state': 'no-sample', 'host': 'site.test', 'links': 40, 'marker': True})))
    with tempfile.TemporaryDirectory() as folder:
        first = write(folder, 'compare-0.log', build_log(entries[:8]))
        # The same site twice keeps the first observation.
        second = write(folder, 'compare-1.log', build_log(entries[8:] + [line('s0.test', {'control': row(99, 99)})]))
        text, ok = compare.report([first, second])
        assert ok, text
        assert '15 sites visited. 14 loaded normally without a blocker. 12 loaded normally' in text, text
        assert '| Ad requests that reached a server | 120 | 24 (80% fewer) | 12 (90% fewer) | 12 (90% fewer) |' in text, text
        assert '| Tracker requests that reached a server | 48 | 12 (75% fewer) | 0 (100% fewer) | 12 (75% fewer) |' in text, text
        assert '| Third-party requests that reached a server | 228 | 96 (58% fewer) | 72 (68% fewer) | 84 (63% fewer) |' in text, text
        assert 'Data downloaded' not in text
        assert 'FariGuard (default) vs uBlock Origin: fewer on 0 sites, equal on 0, more on 12.' in text, text
        assert text.count('FariGuard + EasyList/EasyPrivacy vs uBlock Origin: fewer on 12 sites, equal on 0, more on 0.') == 2, text
        assert '| s1.test | 10 / 4 / 19 | 2 / 1 / 8 | 1 / 0 / 6 | 1 / 1 / 7 |' in text, text
        assert '| Pages needing review | — | 1 of 14 | 0 of 14 | 0 of 14 |' in text, text
        assert 'FariGuard (default) pages needing review: broken.test.' in text, text
        assert 'uBlock Origin 9.9.9' in text and 'gap.test' in text
        assert 'site.test' not in text.split('### Per site')[0]

        small = write(folder, 'compare-2.log', build_log(entries[:3]))
        text, ok = compare.report([small])
        assert not ok and 'Insufficient sample' in text
    print('Stage 4 report checks passed')


if __name__ == '__main__':
    main()
