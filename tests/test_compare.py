"""Offline checks for compare.py: which pages count, and the report. No browser or network."""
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


def page_checks():
    sites = compare.corpus()
    assert len(sites) >= 500 and compare.select(50)[0][1] == compare.SITES[0]
    page = dict(state='visible', host='paper.test', status=200, challenge=False, marker=True, links=28, content=True, dom=180)
    # A page that plain Firefox didn't load says nothing about a blocker.
    for changes in [dict(status=403), dict(status=0), dict(challenge=True), dict(marker=False, links=2, content=False)]:
        state = compare.classify('paper.test', 'paper.test', dict(page, **changes))
        assert compare.verdict(dict(page, state=state), page) == 'inconclusive', changes
    assert compare.classify('paper.test', 'paper.test.bad', page) == 'redirect'
    assert compare.classify('paper.test', 'www.paper.test', page) == 'visible'
    for sample, after in [(None, 'paper.test'), (page, 'other.test')]:
        assert compare.observation('paper.test', 'paper.test', sample, after) == {'state': 'navigation-changed'}
    assert compare.verdict(page, page) == 'pass'
    for changes in [dict(marker=False), dict(links=2), dict(host='www.paper.test'), dict(state='timeout')]:
        assert compare.verdict(page, dict(page, **changes)) == 'review', changes


def main():
    page_checks()
    good = {'control': row(10, 4), 'fari': row(2, 1), 'ubo': row(1, 1)}
    entries = [line(f's{i}.test', good) for i in range(12)]
    # FariGuard lost most links here, so it is a page to review, not a paired site.
    entries.append(line('broken.test', dict(good, fari=row(0, 0, links=2))))
    # Plain Firefox could not load this page, so it says nothing about blockers.
    entries.append(line('blocked.test', dict(good, control=row(0, 0, state='challenge-or-http'))))
    # A missing snapshot is a measurement gap, not breakage.
    entries.append(line('gap.test', dict(good, ubo={'state': 'no-sample', 'host': 'site.test', 'links': 40, 'marker': True})))
    # Refused once, then loaded normally on the second visit: paired, not broken.
    entries.append(line('retry.test', dict(good, fari=row(0, 0, state='challenge-or-http'))))
    entries.append('COMPARE-RETRY ' + json.dumps({'site': 'retry.test', 'profile': 'fari',
                                                  'row': dict(row(2, 1), firstState='challenge-or-http',
                                                              referenceState='visible')}))
    # Refused twice, but plain Firefox was refused on the second visit too: inconclusive.
    entries.append(line('refused.test', dict(good, fari=row(0, 0, state='challenge-or-http'))))
    # Lost most links twice, but plain Firefox got a thinner page the second time too.
    entries.append(line('varied.test', dict(good, fari=row(0, 0, links=2))))
    entries.append('COMPARE-RETRY ' + json.dumps({'site': 'varied.test', 'profile': 'fari',
                                                  'row': dict(row(0, 0, links=2), firstState='visible',
                                                              referenceState='varied')}))
    entries.append('COMPARE-RETRY ' + json.dumps({'site': 'refused.test', 'profile': 'fari',
                                                  'row': dict(row(0, 0, state='challenge-or-http'),
                                                              firstState='challenge-or-http',
                                                              referenceState='challenge-or-http')}))
    with tempfile.TemporaryDirectory() as folder:
        first = write(folder, 'compare-0.log', build_log(entries[:8]))
        # The same site twice keeps the first observation.
        second = write(folder, 'compare-1.log', build_log(entries[8:] + [line('s0.test', {'control': row(99, 99)})]))
        text, ok = compare.report([first, second])
        assert ok, text
        assert '18 sites visited. 17 loaded normally without a blocker. 13 loaded normally' in text, text
        assert '| Ad requests that reached a server | 130 | 26 (80% fewer) | 13 (90% fewer) |' in text, text
        assert '| Tracker requests that reached a server | 52 | 13 (75% fewer) | 13 (75% fewer) |' in text, text
        assert '| Third-party requests that reached a server | 247 | 104 (58% fewer) | 91 (63% fewer) |' in text, text
        assert '3 blocker visits failed or lost content where plain Firefox worked and were repeated once' in text, text
        assert 'loaded normally the second time: retry.test (FariGuard (default)).' in text, text
        assert 'served a different page on the second visit too: refused.test (FariGuard (default)), ' \
               'varied.test (FariGuard (default)).' in text, text
        assert '| retry.test | 10 / 4 / 19 | 2 / 1 / 8 ↻ |' in text, text
        assert 'Data downloaded' not in text
        assert 'FariGuard (default) vs uBlock Origin: fewer on 0 sites, equal on 0, more on 13.' in text, text
        assert 'lists updated' not in text, text
        assert 'loaded normally in all 3 profiles' in text, text
        assert '| s1.test | 10 / 4 / 19 | 2 / 1 / 8 | 1 / 1 / 7 |' in text, text
        assert '| Pages needing review | — | 1 of 17 | 0 of 17 |' in text, text
        assert 'FariGuard (default) pages needing review: broken.test.' in text, text
        assert 'uBlock Origin 9.9.9' in text and 'gap.test' in text
        assert 'site.test' not in text.split('### Per site')[0]

        small = write(folder, 'compare-2.log', build_log(entries[:3]))
        text, ok = compare.report([small])
        assert not ok and 'Insufficient sample' in text
    print('Comparison checks passed')


if __name__ == '__main__':
    main()
