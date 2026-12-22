"""Stage 3.5. Public homepages only. Never record page content or redirect URLs."""
import argparse
import hashlib
import json
import re
import tempfile
import shutil
import time
from pathlib import Path
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parent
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


def run(sites, addon, mode):
    from selenium import webdriver
    from selenium.webdriver.firefox.options import Options
    options = Options()
    options.add_argument('-headless')
    options.page_load_strategy = 'eager'
    options.set_preference('permissions.default.desktop-notification', 2)
    options.set_preference('media.autoplay.default', 5)
    options.set_preference('browser.download.useDownloadDir', False)
    with webdriver.Firefox(options=options) as driver:
        driver.set_window_size(1440, 960)
        driver.set_page_load_timeout(12)
        if addon:
            driver.install_addon(str(addon), temporary=True)
        time.sleep(3)
        print('PROFILE', mode, driver.capabilities['browserVersion'], flush=True)
        results = {}
        main = driver.current_window_handle
        from selenium.common.exceptions import NoSuchWindowException
        for _, host in sites:
            driver.switch_to.new_window('tab')
            results[host] = probe(driver, host)
            for handle in driver.window_handles:
                if handle != main:
                    try:
                        driver.switch_to.window(handle)
                        driver.close()
                    except NoSuchWindowException:
                        pass
            driver.switch_to.window(main)
        return results


def select_sites(sites, subset):
    if subset is None:
        return sites
    wanted = subset.read_text().splitlines()
    selected = [(group, host) for group, host in sites if host in wanted]
    if not selected or len(selected) != len(wanted):
        raise ValueError('Provide a nonempty subset of unique panel hosts')
    return selected


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--shard', type=int, default=0)
    parser.add_argument('--count', type=int, default=1)
    parser.add_argument('--limit', type=int)
    parser.add_argument('--subset', type=Path, help='One panel host per line')
    parser.add_argument('--reverse', action='store_true')
    for label in ('ubo', 'adguard', 'ghostery'):
        parser.add_argument('--'+label, type=Path, help='Trusted local Firefox XPI')
    args = parser.parse_args()
    if not 0 <= args.shard < args.count:
        parser.error('Invalid shard')
    panel = select_sites(corpus(), args.subset)
    sites = panel[args.shard::args.count][:args.limit]
    if not sites:
        parser.error('Empty sample')
    with tempfile.TemporaryDirectory() as tmp:
        xpi = Path(tmp) / 'fari.xpi'
        shutil.copyfile('dist/FariGuard-firefox.zip', xpi)
        modes = [('control', None), ('fari', xpi)]
        for label in ('ubo', 'adguard', 'ghostery'):
            path = getattr(args, label)
            if path:
                modes.append((label, path.resolve(strict=True)))
        fingerprints = [label+'='+hashlib.sha256(path.read_bytes()).hexdigest()
                        for label, path in modes if path]
        print('BUILD', *fingerprints, flush=True)
        for offset in range(0, len(sites), 7):
            batch = sites[offset:offset+7]
            shift = (args.shard + offset // 7) % len(modes)
            order = modes[shift:] + modes[:shift]
            if args.reverse:
                order = order[::-1]
            data = {name: run(batch, addon, name) for name, addon in order}
            for group, host in batch:
                profiles = {name: results[host] for name, results in data.items()}
                result = verdict(profiles['control'], profiles['fari'])
                print('GLOBAL', json.dumps(dict(group=group, site=host, result=result,
                                                **profiles)), flush=True)


if __name__ == '__main__':
    main()
