"""Validate paired Firefox logs and write a reproducible Markdown report."""
import argparse
import json
from collections import Counter, defaultdict
from pathlib import Path
from statistics import median
from global_firefox import corpus, select_sites, verdict


def read_logs(paths, expected, candidate):
    records = {}
    versions = set()
    builds = set()
    for path in paths:
        local_versions = set()
        profiles = set()
        for line in path.read_text(encoding='utf8').splitlines():
            if line.startswith('PROFILE '):
                _, mode, version = line.split()
                profiles.add(mode)
                versions.add(version)
                local_versions.add(version)
            if line.startswith('BUILD '):
                builds.add(line)
            if not line.startswith('GLOBAL '):
                continue
            item = json.loads(line[7:])
            host = item['site']
            if host not in expected or item['group'] != expected[host]:
                raise ValueError('Unrecognized site or group')
            if host in records:
                raise ValueError('Duplicate observation for ' + host)
            if len(local_versions) != 1 or not {'control', candidate} <= profiles:
                raise ValueError('Profiles must use one Firefox version per log')
            item['version'] = version
            item['result'] = verdict(item['control'], item[candidate])
            records[host] = item
        if len(local_versions) != 1:
            raise ValueError('Missing or mixed browser versions within a shard')
    if not versions or len(builds) > 1:
        raise ValueError('Missing or inconsistent browser version or mixed builds')
    if records.keys() != expected.keys():
        raise ValueError(f'Incomplete comparison: {len(records)} of {len(expected)}')
    return [records[h] for h in expected], ' / '.join(sorted(versions)), next(iter(builds), '')


def render(records, version, build, candidate):
    groups = defaultdict(list)
    states = Counter()
    for row in records:
        groups[row['group']].append(row)
        states[row['control']['state']] += 1
    reviews = [row for row in records if row['result'] == 'review']
    passed = [row for row in records if row['result'] == 'pass']
    usable = len(reviews) + len(passed)
    result = [
        f'# Global Firefox {version} comparison · {candidate}', '',
        f'{len(records)} homepages attempted. {usable} had usable controls. '
        f'{len(passed)} passed the smoke checks and {len(reviews)} need review. '
        f'{len(records)-usable} were inconclusive.', '',
        '| Group | Attempted | Passed | Review | Inconclusive |',
        '| --- | ---: | ---: | ---: | ---: |'
    ]
    for name, rows in groups.items():
        counts = Counter(row['result'] for row in rows)
        result.append(f"| {name} | {len(rows)} | {counts['pass']} | {counts['review']} | {counts['inconclusive']} |")
    result += ['', '## Inconclusive controls', '']
    for state, n in sorted(states.items()):
        if state != 'visible':
            result.append(f'- {state} ({n})')
    result += ['', '## Firefox versions and DOMContentLoaded timing', '',
               'Each pair used the same Firefox version. Medians use passing pairs with positive '
               'timings for both profiles. Network conditions and changing content affect timing. '
               'One visit per profile cannot establish a speed advantage.', '']
    for v in sorted({r['version'] for r in records}):
        pairs = [r for r in records if r['version'] == v]
        samples = [r for r in pairs if r['result'] == 'pass' and
                   all(r[m]['dom'] > 0 for m in ('control', candidate))]
        timing = ', '.join(f"{m} {median(r[m]['dom'] for r in samples):g} ms"
                           for m in ('control', candidate)) if samples else 'no timing data'
        result.append(f"- Firefox {v} · {len(pairs)} pairs · {len(samples)} timed · {timing}")
    result += ['', '## Review queue', '',
               'These differences require repeat visits. A challenge, redirect or timeout '
               'can also occur independently of filtering.', '']
    for row in reviews:
        c, f = row['control'], row[candidate]
        reason = f['state']
        if reason == 'visible':
            reason = ('changed host' if f['host'] != c['host'] else
                      'missing marker' if c['marker'] and not f['marker'] else 'fewer links')
        result.append(f"- {row['site']} — {reason}")
    if not reviews:
        result.append('No differences flagged.')
    if build:
        result.extend(['', build])
    return '\n'.join(result)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('logs', type=Path, nargs='+')
    parser.add_argument('--candidate', default='fari', choices=['fari','ubo','adguard','ghostery'])
    parser.add_argument('--review-file', type=Path)
    parser.add_argument('--subset', type=Path)
    args = parser.parse_args()
    expected = {host: group for group, host in select_sites(corpus(), args.subset)}
    rows, version, build = read_logs(args.logs, expected, args.candidate)
    print(render(rows, version, build, args.candidate))
    if args.review_file:
        args.review_file.write_text(''.join(r['site']+'\n' for r in rows if r['result']=='review'))


if __name__ == '__main__':
    main()
