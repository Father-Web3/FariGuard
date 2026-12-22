"""Fari Guard and uBlock Origin on the same public homepages.

Every profile gets the same independent observer add-on (compare_observer.js),
so FariGuard and uBlock Origin are measured identically and neither blocker is
modified. Only aggregate counts are recorded: no URLs, page text or identifiers.

Profiles
  control     Firefox with the observer only
  fari        FariGuard as installed, default settings (built-in EasyList and EasyPrivacy)
  ubo         uBlock Origin from Mozilla Add-ons, default settings

Run:    python tests/compare.py --ubo ubo.xpi --sites 50 --count 5 --shard 0
Report: python tests/compare.py --report results/compare-*.log
"""
import argparse
import hashlib
import json
import os
import re
import secrets
import statistics
import sys
import tempfile
import time
import zipfile
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from queue import Empty, Queue
from threading import Thread
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parent
# Visited first. The others follow in a fixed order that favours none.
SITES = ('theguardian.com', 'cnn.com', 'cnbc.com', 'espn.com', 'theverge.com',
         'techradar.com', 'tomshardware.com', 'gsmarena.com', 'gamespot.com',
         'allrecipes.com', 'timesofindia.indiatimes.com', 'infobae.com')
PROFILES = ('control', 'fari', 'ubo')
BLOCKERS = PROFILES[1:]
LABELS = {'control': 'Firefox, no blocker', 'fari': 'FariGuard (default)', 'ubo': 'uBlock Origin (default)'}
# Page states worth one more visit when plain Firefox loaded the page normally.
RETRY = ('challenge-or-http', 'timeout', 'browser-error', 'missing-content', 'navigation-changed', 'no-sample')

PROBE = """
const nav = performance.getEntriesByType('navigation')[0];
const visible = el => el.getClientRects().length && getComputedStyle(el).visibility === 'visible';
const links = Array.from(document.querySelectorAll('a[href]')).slice(0,150).filter(visible).length;
const marker = Array.from(document.querySelectorAll(
 'main,article,h1,[role=main],input[type=search],input[name=q],textarea[name=q],video'
)).some(visible);
return {
 status:nav?.responseStatus || 0, links, marker,
 content:(document.body?.innerText || '').trim().length >= 160,
 challenge:!!document.querySelector('#challenge-form,#challenge-running,#captcha,iframe[src*="challenges.cloudflare.com"]')
   || /just a moment|access denied|verify you are human|attention required|robot check/i.test(document.title),
 resources:performance.getEntriesByType('resource').length,
 dom:Math.round(nav?.domContentLoadedEventEnd || 0)
};
"""


def corpus():
    rows = [line.split() for line in (ROOT / 'sites.txt').read_text().splitlines()]
    sites = [(row[0], host) for row in rows for host in row[1:]]
    if len(set(h for _, h in sites)) != len(sites) or len(sites) < 500:
        raise ValueError('Need 500 or more distinct hosts')
    for _, host in sites:
        if not re.fullmatch(r'(?:[a-z0-9-]+\.)+[a-z]{2,}', host):
            raise ValueError('Invalid host')
    return sites


def classify(host, final, sample):
    if final not in {host, 'www.' + host}:
        return 'redirect'
    if sample['challenge'] or sample['status'] >= 400:
        return 'challenge-or-http'
    if not 200 <= sample['status'] < 300:
        return 'unverified'
    if sample['marker'] and (sample['links'] >= 3 or sample['content']):
        return 'visible'
    if sample['links'] >= 10 and sample['content']:
        return 'visible'
    return 'missing-content'


def verdict(control, candidate):
    if control['state'] != 'visible':
        return 'inconclusive'
    if candidate['state'] != 'visible' or control['host'] != candidate['host']:
        return 'review'
    if control['marker'] and not candidate['marker']:
        return 'review'
    if control['links'] >= 10 and candidate['links'] < control['links'] * 0.25:
        return 'review'
    return 'pass'


def observation(host, final, sample, after):
    if not isinstance(sample, dict) or final != after:
        return {'state': 'navigation-changed'}
    state = classify(host, final, sample)
    return dict(sample, state=state, host=final if state == 'visible' else None)


def probe(driver, host):
    from selenium.common.exceptions import WebDriverException, TimeoutException
    try:
        driver.get('https://' + host + '/')
        time.sleep(1.5)
        final = urlsplit(driver.current_url).hostname
        sample = driver.execute_script(PROBE)
        return observation(host, final, sample, urlsplit(driver.current_url).hostname)
    except TimeoutException:
        return {'state': 'timeout'}
    except WebDriverException:
        return {'state': 'browser-error'}


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_GET(self):
        self.send_response(200)
        self.send_header('Content-Type', 'text/plain')
        self.send_header('Cache-Control', 'no-store')
        self.end_headers()
        self.wfile.write(b'Fari Guard comparison checkpoint')

    def do_POST(self):
        body = self.rfile.read(min(4096, int(self.headers.get('Content-Length', '0'))))
        if self.path == self.server.secret:
            self.server.snapshots.put(json.loads(body))
        else:
            self.send_error(404)
            return
        self.send_response(204)
        self.end_headers()


def observer_xpi(folder, server):
    target = Path(folder) / 'observer.xpi'
    manifest = {
        'manifest_version': 2, 'name': 'Fari Guard comparison observer', 'version': '1.0',
        'browser_specific_settings': {'gecko': {'id': 'observer@compare.fariguard.test'}},
        'permissions': ['<all_urls>', 'webRequest', 'tabs'],
        'background': {'scripts': ['config.js', 'observer.js']}
    }
    with zipfile.ZipFile(target, 'w') as out:
        out.writestr('manifest.json', json.dumps(manifest))
        out.writestr('config.js', f'const snapshotUrl={json.dumps(server.home + "/snapshot")},'
                                  f'reportUrl={json.dumps(server.home + server.secret)};')
        out.writestr('observer.js', (ROOT / 'compare_observer.js').read_text())
    return target


def firefox(addons):
    from selenium import webdriver
    from selenium.webdriver.firefox.options import Options
    opts = Options()
    if os.getenv('FARI_FIREFOX'):
        opts.binary_location = os.environ['FARI_FIREFOX']
    opts.add_argument('-headless')
    opts.page_load_strategy = 'eager'
    opts.set_preference('permissions.default.desktop-notification', 2)
    opts.set_preference('media.autoplay.default', 5)
    opts.set_preference('browser.download.useDownloadDir', False)
    driver = webdriver.Firefox(options=opts)
    try:
        driver.set_window_size(1440, 960)
        driver.set_page_load_timeout(30)
        for addon in addons:
            driver.install_addon(str(addon), temporary=True)
        return driver
    except Exception:
        driver.quit()
        raise


def close_extra_tabs(driver, keep):
    for handle in driver.window_handles:
        if handle != keep:
            driver.switch_to.window(handle)
            driver.close()
    driver.switch_to.window(keep)


def drain(queue):
    while True:
        try:
            queue.get_nowait()
        except Empty:
            return


def visit(driver, host, server, settle, slots_script):
    from selenium.common.exceptions import WebDriverException
    main = driver.current_window_handle
    driver.switch_to.new_window('tab')
    try:
        row = probe(driver, host)
        if row['state'] != 'visible':
            return row
        # The same pause for every profile lets delayed ad and analytics calls happen.
        time.sleep(settle)
        try:
            row['slots'], row['visible'] = driver.execute_script(slots_script)
            row['load'] = round(driver.execute_script(
                "return performance.getEntriesByType('navigation')[0]?.loadEventEnd || 0"))
            drain(server.snapshots)
            driver.get(server.home + '/snapshot')
            counts = server.snapshots.get(timeout=10)
        except (WebDriverException, Empty):
            return dict(row, state='no-sample')
        if not counts:
            return dict(row, state='no-sample')
        row.update(counts)
        return row
    finally:
        try:
            close_extra_tabs(driver, main)
        except WebDriverException:
            pass


def select(count):
    panel = corpus()
    groups = {host: group for group, host in panel}
    assert set(SITES) <= set(groups)
    rest = sorted((h for h in groups if h not in SITES),
                  key=lambda h: hashlib.sha256(('stage4:' + h).encode()).hexdigest())
    return [(groups[h], h) for h in (list(SITES) + rest)[:count]]


def run(args):
    from effectiveness import SLOTS
    sites = select(args.sites)[args.shard::args.count]
    if not sites:
        raise SystemExit('Empty shard')
    with ThreadingHTTPServer(('127.0.0.1', 0), Handler) as server, tempfile.TemporaryDirectory() as folder:
        server.home = f'http://127.0.0.1:{server.server_port}'
        server.secret = '/' + secrets.token_hex(24)
        server.snapshots = Queue()
        Thread(target=server.serve_forever, daemon=True).start()
        observer = observer_xpi(folder, server)
        fari = Path(folder) / 'fari.xpi'
        fari.write_bytes(Path('dist/FariGuard-firefox.zip').read_bytes())
        addons = {'control': [observer], 'fari': [observer, fari],
                  'ubo': [observer, args.ubo.resolve(strict=True)]}
        drivers = {}
        try:
            for name in PROFILES:
                drivers[name] = firefox(addons[name])
                main = drivers[name].current_window_handle
                # Let each blocker finish loading its lists before the first visit.
                time.sleep(15 if name == 'ubo' else 4)
                close_extra_tabs(drivers[name], main)
            versions = {d.capabilities['browserVersion'] for d in drivers.values()}
            assert len(versions) == 1
            build = {'firefox': versions.pop(), 'shard': args.shard, 'settle': args.settle,
                     'fari': hashlib.sha256(fari.read_bytes()).hexdigest(),
                     'ubo': hashlib.sha256(args.ubo.read_bytes()).hexdigest(),
                     'uboVersion': os.getenv('UBO_VERSION', 'unknown')}
            build['offset'] = args.offset
            print('COMPARE-BUILD', json.dumps(build), flush=True)
            results = []
            for i, (group, host) in enumerate(sites):
                # The order shifts every run, so no profile is always last on a site.
                k = (i + args.offset) % len(PROFILES)
                order = list(PROFILES[k:] + PROFILES[:k])
                rows = {name: visit(drivers[name], host, server, args.settle, SLOTS) for name in order}
                results.append((host, rows))
                print('COMPARE', json.dumps({'group': group, 'site': host, 'order': order,
                                             'profiles': rows}), flush=True)
            # Bot protection can refuse the last of several quick visits from one
            # address. A blocker that failed where plain Firefox succeeded gets one
            # more visit after the rest of the shard. Both outcomes are reported.
            for host, rows in results:
                if rows['control'].get('state') != 'visible':
                    continue
                failing = [name for name in BLOCKERS if rows[name].get('state') in RETRY or
                           (rows[name].get('state') == 'visible' and verdict(rows['control'], rows[name]) == 'review')]
                if not failing:
                    continue
                # Plain Firefox goes again first as the reference for this moment. If the
                # site refuses it, or serves it a different page than before, the site is
                # varying or refusing the runner, so a second failure proves nothing.
                again_control = visit(drivers['control'], host, server, args.settle, SLOTS)
                reference = again_control.get('state')
                if reference == 'visible' and verdict(rows['control'], again_control) != 'pass':
                    reference = 'varied'
                for name in failing:
                    again = dict(visit(drivers[name], host, server, args.settle, SLOTS),
                                 firstState=rows[name].get('state'), referenceState=reference)
                    print('COMPARE-RETRY', json.dumps({'site': host, 'profile': name, 'row': again}), flush=True)
        finally:
            for driver in drivers.values():
                driver.quit()
            server.shutdown()


# Report ---------------------------------------------------------------------

def load(paths):
    sites, builds, retries = {}, [], []
    for path in paths:
        for line in Path(path).read_text(errors='replace').splitlines():
            tag, _, data = line.partition(' ')
            if tag == 'COMPARE':
                row = json.loads(data)
                sites.setdefault(row['site'], row)
            elif tag == 'COMPARE-BUILD':
                builds.append(json.loads(data))
            elif tag == 'COMPARE-RETRY':
                retries.append(json.loads(data))
    for item in retries:
        if item['site'] in sites:
            sites[item['site']]['profiles'][item['profile']] = item['row']
    return sites, builds


def measured(row):
    return row.get('state') == 'visible' and 'answered' in row


def summarize(sites):
    """Split sites into usable, paired and broken, using the page checks above."""
    usable = {s: r for s, r in sites.items() if measured(r['profiles'].get('control', {}))}
    # A failed snapshot is a measurement gap, and a second visit that plain Firefox
    # also failed shows the site refusing the runner. Neither is a broken page.
    review = {name: sorted(s for s, r in usable.items()
                           if r['profiles'].get(name, {}).get('state') != 'no-sample' and
                           r['profiles'].get(name, {}).get('referenceState', 'visible') == 'visible' and
                           verdict(r['profiles']['control'], r['profiles'].get(name, {'state': 'missing'})) == 'review')
              for name in BLOCKERS}
    paired = {s: r for s, r in usable.items()
              if all(measured(r['profiles'].get(n, {})) and
                     verdict(r['profiles']['control'], r['profiles'][n]) == 'pass' for n in BLOCKERS)}
    return usable, paired, review


def total(paired, name, key):
    return sum(r['profiles'][name].get(key, 0) for r in paired.values())


def reduction(base, value):
    return '—' if not base else f'{100 * (base - value) / base:.0f}% fewer'


def report(paths):
    sites, builds = load(paths)
    usable, paired, review = summarize(sites)
    b = builds[0] if builds else {}
    lines = ['## FariGuard and uBlock Origin on public homepages', '',
             f"Firefox {b.get('firefox', '?')} · uBlock Origin {b.get('uboVersion', '?')} "
             f"(Mozilla Add-ons, sha256 {b.get('ubo', '?')[:12]}…) · FariGuard sha256 {b.get('fari', '?')[:12]}… · "
             f"{b.get('settle', '?')}-second settle per visit", '',
             f'{len(sites)} sites visited. {len(usable)} loaded normally without a blocker. '
             f'{len(paired)} loaded normally in all {len(PROFILES)} profiles and form the paired sample below.', '']
    if len(builds) and len({x['ubo'] for x in builds}) != 1:
        lines.append('**Warning:** shards used different uBlock Origin files.')
    retried = [(s, n, r['profiles'][n]) for s, r in sorted(usable.items()) for n in BLOCKERS
               if 'firstState' in r['profiles'].get(n, {})]
    if retried:
        fine = {(s, n) for s, n, row in retried if verdict(usable[s]['profiles']['control'], row) == 'pass'}
        recovered = [f'{s} ({LABELS[n]})' for s, n, row in retried if (s, n) in fine]
        refused = [f'{s} ({LABELS[n]})' for s, n, row in retried
                   if (s, n) not in fine and row.get('referenceState', 'visible') != 'visible']
        lines += [f'{len(retried)} blocker visits failed or lost content where plain Firefox worked and were repeated '
                  f'once at the end of their batch, with plain Firefox visiting again first. {len(recovered)} loaded '
                  f'normally the second time' + (': ' + ', '.join(recovered) + '.' if recovered else '.')]
        if refused:
            lines.append(f'Inconclusive, because plain Firefox was refused or served a different page on the second '
                         f'visit too: ' + ', '.join(refused) + '.')
        lines.append('')
    rows = [('Ad requests that reached a server', 'adAnswered'),
            ('Tracker requests that reached a server', 'trackerAnswered'),
            ('Third-party requests that reached a server', 'thirdAnswered'),
            ('All requests that reached a server', 'answered')]
    lines += ['| Paired sample | ' + ' | '.join(LABELS[n] for n in PROFILES) + ' |',
              '| --- | ' + ' | '.join('---:' for _ in PROFILES) + ' |']
    for label, key in rows:
        base = total(paired, 'control', key)
        cells = [str(base)] + [f'{total(paired, n, key)} ({reduction(base, total(paired, n, key))})' for n in BLOCKERS]
        lines.append(f'| {label} | ' + ' | '.join(cells) + ' |')
    lines.append('| Visible ad slot candidates | ' + ' | '.join(str(total(paired, n, 'visible')) for n in PROFILES) + ' |')
    medians = []
    for n in PROFILES:
        values = [r['profiles'][n].get('dom', 0) for r in paired.values() if r['profiles'][n].get('dom', 0) > 0]
        medians.append(f'{statistics.median(values):.0f} ms' if values else '—')
    lines.append('| Median DOMContentLoaded | ' + ' | '.join(medians) + ' |')
    lines.append('| Pages needing review | — | ' + ' | '.join(
        f'{len(review[n])} of {len(usable)}' for n in BLOCKERS) + ' |')
    lines += ['', '### Head to head, ad and tracker requests that reached a server', '']
    for name in ('fari',):
        fewer = same = more = 0
        for r in paired.values():
            p = r['profiles']
            mine = p[name]['adAnswered'] + p[name]['trackerAnswered']
            theirs = p['ubo']['adAnswered'] + p['ubo']['trackerAnswered']
            fewer += mine < theirs
            same += mine == theirs
            more += mine > theirs
        lines.append(f'- {LABELS[name]} vs uBlock Origin: fewer on {fewer} sites, equal on {same}, more on {more}.')
    lines += ['', '### Head to head, all third-party requests that reached a server', '',
              'Fewer is only better when the page still works, so read this with the review row above.', '']
    for name in ('fari',):
        fewer = sum(r['profiles'][name]['thirdAnswered'] < r['profiles']['ubo']['thirdAnswered'] for r in paired.values())
        more = sum(r['profiles'][name]['thirdAnswered'] > r['profiles']['ubo']['thirdAnswered'] for r in paired.values())
        lines.append(f'- {LABELS[name]} vs uBlock Origin: fewer on {fewer} sites, equal on {len(paired) - fewer - more}, more on {more}.')
    lines += ['', '### Per site · ads / trackers / third-party requests that reached a server', '',
              '| Site | ' + ' | '.join(LABELS[n] for n in PROFILES) + ' |',
              '| --- | ' + ' | '.join('---:' for _ in PROFILES) + ' |']
    for site in sorted(usable):
        p = usable[site]['profiles']
        cells = []
        for n in PROFILES:
            row = p.get(n, {})
            if not measured(row):
                cells.append(row.get('state', 'missing'))
            else:
                flag = ' ⚠' if n != 'control' and site in review.get(n, []) else ''
                if 'firstState' in row:
                    flag += ' ↻'
                cells.append(f"{row['adAnswered']} / {row['trackerAnswered']} / {row.get('thirdAnswered', 0)}{flag}")
        lines.append(f'| {site} | ' + ' | '.join(cells) + ' |')
    for name in BLOCKERS:
        if review[name]:
            lines.append(f'\n{LABELS[name]} pages needing review: ' + ', '.join(review[name]) + '.')
    lines += ['', 'Counts come from one independent observer installed identically in every profile. '
              'A request counts as reaching a server when the server responded or redirected it. '
              'Third-party means Firefox marked the request as third-party to the page. '
              'Host groups are coarse estimates and miss ads served from other domains. Each site was '
              'visited once per profile, in rotating order, from a GitHub runner, so single-site '
              'differences can be noise. Visible slot candidates use common ad selectors and can include '
              'empty boxes. A ⚠ marks a page that lost content or links compared with plain Firefox. '
              'A ↻ marks a page that needed a second visit.']
    ok = len(paired) >= 10 and total(paired, 'control', 'adAnswered') > 0
    if not ok:
        lines.append('\n**Insufficient sample.** Fewer than 10 paired sites or no ad requests seen in plain Firefox.')
    return '\n'.join(lines), ok


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--report', nargs='+', type=Path, help='Merge comparison logs into a summary')
    parser.add_argument('--ubo', type=Path, help='uBlock Origin XPI downloaded and verified by the workflow')
    parser.add_argument('--sites', type=int, default=50)
    parser.add_argument('--count', type=int, default=1)
    parser.add_argument('--shard', type=int, default=0)
    parser.add_argument('--settle', type=float, default=8)
    parser.add_argument('--offset', type=int, default=int(os.getenv('GITHUB_RUN_ID', '0')) % 4,
                        help='Shift the profile visit order; defaults to the workflow run id')
    args = parser.parse_args()
    if args.report:
        text, ok = report(args.report)
        print(text)
        if os.getenv('GITHUB_STEP_SUMMARY'):
            with open(os.environ['GITHUB_STEP_SUMMARY'], 'a') as out:
                print(text, file=out)
        sys.exit(0 if ok else 1)
    if not args.ubo or not 0 <= args.shard < args.count or args.sites < 1:
        parser.error('--ubo, a valid shard and a positive site count are required')
    run(args)


if __name__ == '__main__':
    main()
