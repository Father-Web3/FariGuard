"""Time how long Firefox waits for Fari Guard at startup, in a real browser.

Every request waits until the background page is ready, so this is what delays
the first pages. Each package is installed in its own profile and reloaded the
same number of times; the times come from the background page itself. Give two
or more packages to compare them:

  python tests/startup.py old/FariGuard-firefox.zip dist/FariGuard-firefox.zip

The last package must also start from its prepared lists, and block and hide
from them.
"""
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from statistics import median
from threading import Thread
from time import sleep, time
from urllib.parse import parse_qs, urlsplit
import json
import sys
import tempfile
import zipfile
from selenium import webdriver
from selenium.webdriver.firefox.options import Options
from selenium.webdriver.support.ui import WebDriverWait

RUNS = 8
READY = '.finally(()=>{loaded=true;});'
hits, times = [], []

PROBE = r'''
(async()=>{
  const wait=ms=>new Promise(done=>setTimeout(done,ms));
  const {probe={run:0,had:false}}=await browser.storage.local.get('probe');
  while(!globalThis.fariReady) await wait(2);
  await fetch(callback+'ready?run='+probe.run+'&ms='+globalThis.fariReady+'&prepared='+(probe.had?1:0));
  if(probe.run>=runs) return fetch(callback+'done');
  // Leave time to prepare the lists for the next start.
  let had=false;
  for(let i=0;i<(prepares?300:15) && !had;i++) {
    await wait(100);
    had=!!(await browser.storage.local.get('prepared')).prepared?.text;
  }
  await browser.storage.local.set({probe:{run:probe.run+1,had}});
  await wait(300);
  browser.runtime.reload();
})();
'''


class Fixture(BaseHTTPRequestHandler):
    def do_GET(self):
        url = urlsplit(self.path)
        hits.append(url.path)
        if url.path == '/ready':
            q = parse_qs(url.query)
            times.append((int(q['run'][0]), float(q['ms'][0]), q['prepared'][0] == '1'))
        page = url.path == '/'
        data = (b'<!doctype html><div class="ad-banner">ad</div><p id="news">news</p>'
                b'<script src="/pagead/fixture.js"></script><script src="/normal.js"></script>') if page else b'1'
        self.send_response(200)
        self.send_header('Content-Type', 'text/html' if page else 'text/javascript')
        self.send_header('Cache-Control', 'no-store')
        self.end_headers()
        self.wfile.write(data)

    def log_message(self, *args):
        pass


def package(source, target, callback):
    """The package with one line that notes the time when it is ready."""
    with zipfile.ZipFile(source) as src, zipfile.ZipFile(target, 'w') as out:
        manifest = json.loads(src.read('manifest.json'))
        js = src.read('background.js').decode()
        assert js.count(READY) == 1
        js = js.replace(READY, '.finally(()=>{loaded=true;globalThis.fariReady=performance.now();});')
        manifest['background']['scripts'].append('probe.js')
        for name in src.namelist():
            if name not in ('manifest.json', 'background.js'):
                out.writestr(name, src.read(name))
        out.writestr('manifest.json', json.dumps(manifest))
        out.writestr('background.js', js)
        prepares = 'prepare.js' in src.namelist()
        out.writestr('probe.js', f'const callback={json.dumps(callback)},runs={RUNS},prepares={json.dumps(prepares)};' + PROBE)
    return manifest['version'], prepares


def main():
    packages = sys.argv[1:] or ['dist/FariGuard-firefox.zip']
    with ThreadingHTTPServer(('127.0.0.1', 0), Fixture) as server, tempfile.TemporaryDirectory() as folder:
        Thread(target=server.serve_forever, daemon=True).start()
        home = f'http://127.0.0.1:{server.server_port}/'
        for number, source in enumerate(packages):
            hits.clear()
            times.clear()
            addon = Path(folder) / f'{number}.xpi'
            version, prepares = package(source, addon, home)
            options = Options()
            options.add_argument('-headless')
            with webdriver.Firefox(options=options) as driver:
                driver.install_addon(str(addon), temporary=True)
                end = time() + 150
                while '/done' not in hits and time() < end:
                    sleep(0.2)
                assert '/done' in hits, f'{source}: only {len(times)} starts'
                later = [ms for run, ms, _ in times if run > 0]
                print(f"Firefox {driver.capabilities['browserVersion']}, Fari Guard {version} ({source}): "
                      f"first start {times[0][1]:.0f} ms, later starts {median(later):.0f} ms "
                      f"({min(later):.0f}-{max(later):.0f})", flush=True)
                if prepares:
                    assert all(had for run, _, had in times if run > 0), times
                hits.clear()
                driver.get(home)
                WebDriverWait(driver, 10).until(lambda d: not d.find_element('css selector', '.ad-banner').is_displayed())
                assert driver.find_element('id', 'news').is_displayed()
                assert '/normal.js' in hits and '/pagead/fixture.js' not in hits, hits
        print('Firefox blocks and hides after starting from saved lists')
        server.shutdown()


if __name__ == '__main__':
    main()
