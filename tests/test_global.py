import json
import tempfile
import unittest
from pathlib import Path

from global_firefox import classify, corpus, verdict, observation, select_sites
from global_report import read_logs, render


class GlobalTests(unittest.TestCase):
    sample = dict(state='visible', host='paper.test', status=200, challenge=False,
                  marker=True, links=28, content=True, dom=180)

    def test_panel_coverage(self):
        rows = corpus()
        self.assertGreaterEqual(len(rows), 500)
        shards = [rows[i::20] for i in range(20)]
        self.assertEqual(sorted(sum(shards, [])), sorted(rows))
        for shard in shards:
            self.assertEqual({g for g, _ in shard}, {g for g, _ in rows})

    def test_unreliable_controls(self):
        for changes in [dict(status=403), dict(status=0), dict(challenge=True),
                        dict(marker=False, links=2, content=False)]:
            row = dict(self.sample, **changes)
            state = classify('paper.test', 'paper.test', row)
            self.assertEqual(verdict(dict(row, state=state), self.sample), 'inconclusive')
        self.assertEqual(classify('paper.test', 'paper.test.bad', self.sample), 'redirect')
        self.assertEqual(classify('paper.test', 'www.paper.test', self.sample), 'visible')

    def test_navigation_races_never_count_as_success(self):
        for sample, after in [(None, 'paper.test'), (self.sample, 'other.test')]:
            result = observation('paper.test', 'paper.test', sample, after)
            self.assertEqual(result, {'state': 'navigation-changed'})
            self.assertEqual(verdict(result, self.sample), 'inconclusive')
            self.assertEqual(verdict(self.sample, result), 'review')

    def test_followup_only_accepts_unique_known_hosts(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / 'subset.txt'
            rows = corpus()
            path.write_text(rows[0][1])
            self.assertEqual(select_sites(rows, path), rows[:1])
            for text in ['', 'unknown.test', (rows[0][1]+'\n')*2]:
                path.write_text(text)
                with self.assertRaises(ValueError):
                    select_sites(rows, path)

    def test_regressions_need_review(self):
        self.assertEqual(verdict(self.sample, self.sample), 'pass')
        for changes in [dict(marker=False), dict(links=2), dict(host='www.paper.test'),
                        dict(state='timeout'), dict(state='challenge-or-http')]:
            self.assertEqual(verdict(self.sample, dict(self.sample, **changes)), 'review')

    def test_distinct_browser_shards_keep_paired_profiles_together(self):
        with tempfile.TemporaryDirectory() as tmp:
            expected = {}
            logs = []
            for v in ('161.0','162.0'):
                host = 'paper'+v[:3]+'.test'
                expected[host] = 'news'
                row = dict(site=host, group='news', control=self.sample, fari=self.sample)
                log = Path(tmp) / host
                log.write_text(f'PROFILE control {v}\nPROFILE fari {v}\nGLOBAL '+json.dumps(row)+'\n')
                logs.append(log)
            rows, versions, build = read_logs(logs, expected, 'fari')
            self.assertEqual(versions, '161.0 / 162.0')
            self.assertIn('Firefox 161.0 · 1 pairs', render(rows, versions, build, 'fari'))
            log.write_text(log.read_text().replace('fari 162.0', 'fari 161.0'))
            with self.assertRaises(ValueError):
                read_logs(logs, expected, 'fari')

    def test_report_rechecks_verdict_and_rejects_incomplete_or_duplicate_inputs(self):
        expected = {'paper.test': 'news'}
        item = dict(site='paper.test', group='news', control=self.sample,
                    fari=dict(self.sample, links=0), result='pass')
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / 'sample.log'
            path.write_text('PROFILE control 162.0\nPROFILE fari 162.0\nGLOBAL '+json.dumps(item)+'\n')
            records, version, build = read_logs([path], expected, 'fari')
            self.assertIn('paper.test — fewer links', render(records, version, build, 'fari'))
            with self.assertRaises(ValueError):
                read_logs([path, path], expected, 'fari')
            with self.assertRaises(ValueError):
                read_logs([path], dict(expected, missing='news'), 'fari')


if __name__ == '__main__':
    unittest.main()
