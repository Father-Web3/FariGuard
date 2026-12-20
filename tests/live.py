"""Opt-in public-page smoke tests. Each pass gets an empty Firefox profile."""
import json
import os
import shutil
import tempfile
import zipfile
from pathlib import Path
from threading import Thread
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlsplit

from selenium import webdriver
from selenium.common.exceptions import TimeoutException, WebDriverException
from selenium.webdriver.firefox.options import Options
from selenium.webdriver.support.ui import WebDriverWait

PAGES = {
    'https://civil.ge/ka/': 'a[href*="/ka/archives/"]',
    'https://1tv.ge/': 'a[href*="/akhali-ambebi/politika/"]',
    'https://publika.ge/': 'article a[href], h2 a[href], h3 a[href]',
    'https://www.wikipedia.org/': '#searchInput',
    'https://www.python.org/': '#mainnav a',
    'https://developer.mozilla.org/en-US/': 'main h1',
    'https://news.ycombinator.com/': '.titleline a',
    'https://www.theguardian.com/international': 'main a[href*="/20"]',
}


def report(**data):
    print('QUALITY ' + json.dumps(data), flush=True)


class Result(BaseHTTPRequestHandler):
    ready = False
    failed = False
    replay = None

    def do_GET(self):
        self.send_response(200)
        self.send_header('Content-Type', 'text/plain')
        self.end_headers()
        self.wfile.write(b'End of page sample')

    def do_POST(self):
        data = json.loads(self.rfile.read(min(int(self.headers['Content-Length']), 4096)))
        if self.path == '/replay':
            Result.replay = data
        else:
            Result.failed = data.get('failed', True)
            if not Result.failed:
                report(firefoxLists=data['counts'])
        self.send_response(204)
        self.end_headers()
        Result.ready = True


def with_lists(xpi, target, port):
    # The settings driver uses production list handlers. Only this test
    # package can include the optional in-memory replay benchmark.
    baseline = os.environ.get('BASELINE_DIR')
    with zipfile.ZipFile(xpi) as src, zipfile.ZipFile(target, 'w') as out:
        for name in src.namelist():
            data = src.read(name)
            if name == 'manifest.json':
                manifest = json.loads(data)
                manifest['background']['scripts'].append('open.js')
                if baseline:
                    manifest['background']['scripts'].extend(['original.js', 'replay.js'])
                data = json.dumps(manifest)
            if name == 'settings.html':
                data = data.replace(b'</body>', b'<script src="live.js"></script></body>')
            out.writestr(name, data)
        if baseline:
            root = Path(baseline)
            original = '\n'.join((root / f).read_text() for f in ('engine.js', 'syntax.js', 'rules.js'))
            out.writestr('original.js', 'const Original=(()=>{\n' + original +
                         '\nreturn {engine:Engine,rules:Filters,syntax:FilterSyntax};})();')
            hosts = [urlsplit(url).hostname for url in PAGES]
            out.writestr('replay.js',
                         f'const replayEndpoint="http://127.0.0.1:{port}/replay";\n'
                         f'const replaySites={json.dumps(hosts)};\n' +
                         Path('tests/replay.js').read_text())
        out.writestr('open.js',
                     'browser.runtime.onInstalled.addListener(() => browser.runtime.openOptionsPage());')
        out.writestr('live.js', 'const port=' + str(port) + ';\n' + r'''
(async () => {
  const send = message => browser.runtime.sendMessage(message);
  const result = {failed:true, counts:{}};
  try {
    let status = await send({action:'filters'});
    // The five lists this check has always measured, downloaded live.
    for (const name of ['EasyList','EasyPrivacy','Turkish','Russian','Cookies']) {
      status = await send({action:'fetchList',name});
      if (status.error) throw Error(status.error);
    }
    for (const [name,{examples,...counts}] of Object.entries(status.stats)) {
      result.counts[name] = counts;
    }
    const regional = await send({action:'rules',custom:'',ge:true});
    result.failed = status.enabled.length !== 5 || !regional.ge || !regional.stats.Georgian;
    if (!result.failed && regional.stats.Georgian.skipped) result.failed = true;
    if (!result.failed) result.counts.Georgian = {
      network:regional.stats.Georgian.network, cosmetic:regional.stats.Georgian.cosmetic
    };
  } finally {
    await fetch('http://127.0.0.1:' + port + '/', {method:'POST',body:JSON.stringify(result)});
  }
})();''')


def probe(driver, url, selector):
    phase = 'navigation timeout'
    try:
        driver.get(url)
        phase = 'missing marker or navigation links'
        host = urlsplit(url).hostname
        WebDriverWait(driver, 8).until(lambda d:
            urlsplit(d.current_url).hostname == host
            and any(e.is_displayed() for e in d.find_elements('css selector', selector)[:10])
            and len(d.find_elements('css selector', 'a[href]')) >= 10)
        return 'visible'
    except TimeoutException:
        if phase == 'navigation timeout':
            return phase
        try:
            links = len(driver.find_elements('css selector','a[href]'))
            markers = len(driver.find_elements('css selector',selector))
            # Keep navigation diagnostics aggregate. Never publish page text,
            # redirected URLs or challenge tokens. A failed marker still fails.
            status = driver.execute_script("""
                const nav = performance.getEntriesByType('navigation')[0];
                return {response: Number(nav?.responseStatus) || 0,
                        articles: document.querySelectorAll('article').length,
                        challenge: Boolean(document.querySelector(
                            '#challenge-form, #challenge-running, #captcha, iframe[src*="challenges.cloudflare.com"]'
                        ))};
            """)
            report(site=host, sameHost=urlsplit(driver.current_url).hostname == host,
                   navigation=status)
            return f'inconclusive ({links} links, {markers} matching elements)'
        except WebDriverException:
            return phase
    except WebDriverException as exc:
        return type(exc).__name__


def run(mode, xpi=None, port=None):
    options = Options()
    options.add_argument('-headless')
    options.page_load_strategy = 'eager'
    results = {}
    with webdriver.Firefox(options=options) as driver:
        driver.set_page_load_timeout(22)
        if xpi:
            driver.install_addon(str(xpi), temporary=True)
        if mode == 'lists':
            WebDriverWait(driver, 155).until(lambda _: Result.ready)
            if Result.failed:
                raise RuntimeError('Optional list installation failed in Firefox')
            driver.switch_to.window(driver.window_handles[0])
        for url, marker in PAGES.items():
            results[urlsplit(url).hostname] = probe(driver, url, marker)
        report(mode=mode, firefox=driver.capabilities['browserVersion'], pages=results)
        if port and os.environ.get('BASELINE_DIR'):
            driver.get(f'http://127.0.0.1:{port}/replay')
            WebDriverWait(driver, 60).until(lambda _: Result.replay is not None)
            report(firefoxReplay=Result.replay)
            counts = Result.replay['current']['lists'].values()
            active = sum(c['active'] for c in counts)
            skipped = sum(c['skipped'] for c in counts)
            inactive = sum(c['inactive'] - c['unknown'] for c in counts)
            network = sum(c['network'] for c in counts)
            net_skipped = sum(c['networkSkipped'] for c in counts)
            assert 0 <= inactive <= skipped and 0 <= net_skipped <= skipped - inactive
            applicable = active + skipped - inactive
            passed = applicable > 0 and 100 * active >= 99 * applicable
            report(coverage={
                'active': active, 'skipped': skipped, 'knownInactive': inactive,
                'overallPercent': round(100 * active / (active + skipped), 3),
                'overallTargetMet': 100 * active >= 99 * (active + skipped),
                'firefoxTargetMet': passed, 'firefoxApplicable': applicable,
                'firefoxPercent': round(100 * active / applicable, 3),
                'networkPercent': round(100 * network / (network + net_skipped), 3),
                'network': network, 'networkSkipped': net_skipped
            })
            if not passed:
                raise RuntimeError('Firefox-applicable acceptance below 99%')
            if Result.replay.get('sites', 0) < 3:
                raise RuntimeError('Insufficient replay sample')
    return results


def main():
    with tempfile.TemporaryDirectory() as directory:
        xpi = Path(directory) / 'default.xpi'
        shutil.copyfile('dist/FariGuard.zip', xpi)
        control = run('control')
        default = run('default', xpi)
        with ThreadingHTTPServer(('127.0.0.1', 0), Result) as server:
            Thread(target=server.serve_forever, daemon=True).start()
            variant = Path(directory) / 'lists.xpi'
            with_lists(xpi, variant, server.server_port)
            lists = run('lists', variant, server.server_port)
            server.shutdown()
    usable = [site for site, state in control.items() if state == 'visible']
    if (len(usable) < 5 or not any(site.endswith('.ge') for site in usable)
            or any(result[site] != 'visible' for site in usable for result in (default, lists))):
        raise RuntimeError('Insufficient controls or page regression. Inspect QUALITY lines.')


if __name__ == '__main__':
    main()
