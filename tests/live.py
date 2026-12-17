"""Opt-in public-page smoke tests. Each pass gets an empty Firefox profile."""
import json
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

    def do_POST(self):
        data = json.loads(self.rfile.read(min(int(self.headers['Content-Length']), 4096)))
        Result.failed = data.get('failed', True)
        if not Result.failed:
            report(firefoxLists=data['counts'])
        self.send_response(204)
        self.end_headers()
        Result.ready = True


def with_lists(xpi, target, port):
    # Add only a settings-page driver. All downloads and parsing go through
    # the installed extension's production message handlers.
    with zipfile.ZipFile(xpi) as src, zipfile.ZipFile(target, 'w') as out:
        for name in src.namelist():
            data = src.read(name)
            if name == 'manifest.json':
                manifest = json.loads(data)
                manifest['background']['scripts'].append('open.js')
                data = json.dumps(manifest)
            if name == 'settings.html':
                data = data.replace(b'</body>', b'<script src="live.js"></script></body>')
            out.writestr(name, data)
        out.writestr('open.js',
                     'browser.runtime.onInstalled.addListener(() => browser.runtime.openOptionsPage());')
        out.writestr('live.js', 'const port=' + str(port) + ';\n' + r'''
(async () => {
  const send = message => browser.runtime.sendMessage(message);
  const result = {failed:true, counts:{}};
  try {
    let status = await send({action:'filters'});
    for (const name of status.available) {
      status = await send({action:'fetchList',name});
      if (status.error) throw Error(status.error);
    }
    for (const [name,{examples,...counts}] of Object.entries(status.stats)) {
      result.counts[name] = counts;
    }
    result.failed = status.enabled.length !== 4;
  } finally {
    await fetch('http://127.0.0.1:' + port + '/', {method:'POST',body:JSON.stringify(result)});
  }
})();''')


def probe(driver, url, selector):
    try:
        driver.get(url)
        host = urlsplit(url).hostname
        WebDriverWait(driver, 8).until(lambda d:
            urlsplit(d.current_url).hostname == host
            and any(e.is_displayed() for e in d.find_elements('css selector', selector)[:10])
            and len(d.find_elements('css selector', 'a[href]')) >= 10)
        return 'visible'
    except TimeoutException:
        return 'timeout or missing marker'
    except WebDriverException as exc:
        return type(exc).__name__


def run(mode, xpi=None):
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
            lists = run('lists', variant)
            server.shutdown()
    usable = [site for site, state in control.items() if state == 'visible']
    if len(usable) < 3 or any(result[site] != 'visible' for site in usable
                             for result in (default, lists)):
        raise RuntimeError('Insufficient controls or page regression. Inspect QUALITY lines.')


if __name__ == '__main__':
    main()
