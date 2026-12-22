"""Compare Firefox profiles using a loopback fixture and optional public homepages."""
import argparse
import json
import os
import secrets
import tempfile
import time
import zipfile
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from queue import Queue
from threading import Thread

from selenium import webdriver
from selenium.common.exceptions import WebDriverException
from selenium.webdriver.firefox.options import Options
from selenium.webdriver.support.ui import WebDriverWait

from global_firefox import PROBE, ROOT, corpus, observation, probe, verdict
from urllib.parse import urlsplit

SITES = ('theguardian.com', 'cnn.com', 'cnbc.com', 'espn.com', 'theverge.com',
         'techradar.com', 'tomshardware.com', 'gsmarena.com', 'gamespot.com',
         'allrecipes.com', 'timesofindia.indiatimes.com', 'infobae.com')
ADS = ('pagead/banner.js', 'gampad/ads?unit=1', 'adsbygoogle.js', 'prebid.min.js')
GOOD = ('pageadmin.js', 'gampad/editor.js', 'adsbygoogle-guide.js', 'prebid-news.js')
TRACKERS = ('collect.js', 'analytics.js')
SLOTS = """
const slots = [...document.querySelectorAll(
  '[data-ad-slot],ins.adsbygoogle,[data-google-query-id],iframe[src*="doubleclick.net/"],.ad-banner,.advertisement,.ad-slot,[id^="div-gpt-ad"]'
)];
return [slots.length,slots.filter(el => {
  const rect=el.getBoundingClientRect();
  return rect.width>=10 && rect.height>=10 && el.checkVisibility({opacityProperty:true,visibilityProperty:true});
}).length];
"""


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_POST(self):
        if self.path != self.server.secret:
            self.send_error(404)
            return
        body = self.rfile.read(min(512, int(self.headers.get('Content-Length', '0'))))
        self.server.snapshots.put(json.loads(body))
        self.send_response(204)
        self.end_headers()

    def do_GET(self):
        self.server.hits.add(self.path)
        if self.path.startswith('/hop-'):
            # Only the two fixed redirect kinds. The header uses fixed text, never request text.
            kinds = {'/hop-good': 'good', '/hop-bad': 'bad'}
            if self.path not in kinds:
                self.send_error(404)
                return
            kind = 'good' if self.path == '/hop-good' else 'bad'
            self.send_response(302)
            self.send_header('Location', f'{self.server.destination(kind)}/land-{kind}')
            self.end_headers()
            return
        body = '<main>destination</main>'
        mime = 'text/html'
        if self.path == '/fixture':
            body = """<!doctype html><main>
              <div class="ad-banner">Banner</div><div data-ad-slot="1">Paid</div>
              <div class="advertisement">Ad</div><div class="ad-slot">Sponsor</div>
              <div class="ad-banner-guide">Editorial</div><div class="ad-slotting">Sports</div>
              <article>Article</article><button id="open">Open</button>
              <script>window.loaded=[]</script></main>"""
            for path in ADS + GOOD + TRACKERS:
                prefix = self.server.destination('bad') if path in TRACKERS else ''
                body += f'<script src="{prefix}/{path}"></script>'
        elif self.path[1:] in ADS + GOOD + TRACKERS:
            mime = 'application/javascript'
            body = f'window.loaded.push({json.dumps(self.path[1:])})'
        self.send_response(200)
        self.send_header('Content-Type', mime)
        self.send_header('Cache-Control', 'no-store')
        self.end_headers()
        self.wfile.write(body.encode())


def package(folder, mode, server, *, video_probe=False):
    target = Path(folder) / (mode+'.xpi')
    with zipfile.ZipFile('dist/FariGuard-firefox.zip') as src, zipfile.ZipFile(target, 'w') as out:
        manifest = json.loads(src.read('manifest.json'))
        js = src.read('background.js').decode()
        if mode == 'fixture':
            # Only this loopback profile enables redirect blocking and a custom destination.
            anchor = 'let config=structuredClone(Engine.defaults)'
            assert js.count(anchor) == 1
            js = js.replace(anchor, "let config={...structuredClone(Engine.defaults),redirects:true,block:['127.0.0.1']}")
        else:
            sensor = (f'const videoProbe={json.dumps(video_probe)};\n'
                      f'const snapshotUrl={json.dumps(server.home+"/snapshot")},'
                      f'reportUrl={json.dumps(server.home+server.secret)};\n'
                      + (ROOT / 'effectiveness.js').read_text())
            if mode == 'control':
                del manifest['content_scripts']
                manifest['background']['scripts'] = ['background.js']
                js = """browser.webRequest.onBeforeRequest.addListener(d=>{measureRequest(d,{});},
                  {urls:['http://*/*','https://*/*','ws://*/*','wss://*/*']});"""
            else:
                anchor = 'd=>loaded?filter(d):ready.then(()=>filter(d))'
                assert js.count(anchor) == 1
                js = js.replace(anchor, 'async d=>measureRequest(d,await (loaded?filter(d):ready.then(()=>filter(d))))')
            js = "'use strict';\n"+sensor+'\n'+js
        for name in src.namelist():
            if name not in ('manifest.json','background.js'):
                out.writestr(name, src.read(name))
        out.writestr('manifest.json', json.dumps(manifest))
        out.writestr('background.js', js)
    return target


def browser(addon, *, allow_muted=False, headed=False):
    opts = Options()
    if os.getenv('FARI_FIREFOX_BINARY'):
        opts.binary_location = os.environ['FARI_FIREFOX_BINARY']
    if os.getenv('FARI_DISABLE_MSE') == '1':
        opts.set_preference('media.mediasource.enabled', False)
    if not headed:
        opts.add_argument('-headless')
    opts.page_load_strategy = 'eager'
    opts.set_preference('permissions.default.desktop-notification', 2)
    opts.set_preference('media.autoplay.default', 1 if allow_muted else 5)
    driver = webdriver.Firefox(options=opts)
    try:
        driver.set_window_size(1440, 960)
        driver.set_page_load_timeout(12)
        if addon:
            driver.install_addon(str(addon), temporary=True)
            time.sleep(2)
        return driver
    except Exception:
        driver.quit()
        raise


def fixture(server, addon):
    server.hits.clear()
    with browser(addon) as driver:
        driver.get(server.home+'/fixture')
        wait = WebDriverWait(driver, 5)
        if addon:
            wait.until(lambda d: d.execute_script(SLOTS)[1] == 0)
        loaded = driver.execute_script('return window.loaded')
        assert set(loaded) == {p for p in ADS+GOOD+TRACKERS if '/'+p in server.hits}
        result = {k:sum(p in loaded for p in paths)
                  for k, paths in [('ads', ADS), ('trackers', TRACKERS), ('good', GOOD)]}
        result['visible'] = driver.execute_script(SLOTS)[1]
        result['editorial'] = sum(e.is_displayed() for e in driver.find_elements(
            'css selector', '.ad-banner-guide,.ad-slotting,article'))
        main = driver.current_window_handle
        for kind in ('good','bad'):
            # Firefox reports the blank target before its delayed destination.
            driver.execute_script("""
              const target=arguments[0];
              document.querySelector('#open').onclick=()=>{
                const popup=window.open('about:blank','_blank');
                if(popup) setTimeout(()=>popup.location=target, 450);
              };
            """, server.destination(kind)+'/popup-'+kind)
            driver.find_element('id','open').click()
            wait.until(lambda d: len(d.window_handles) == 2)
            time.sleep(1.4)
            result['popup-'+kind] = '/popup-'+kind in server.hits
            for tab in driver.window_handles:
                if tab != main:
                    driver.switch_to.window(tab)
                    driver.close()
            driver.switch_to.window(main)
        for kind in ('good','bad'):
            try:
                driver.get(server.home+'/hop-'+kind)
            except WebDriverException:
                if not addon or kind != 'bad':
                    raise
            assert '/hop-'+kind in server.hits
            result['redirect-'+kind] = '/land-'+kind in server.hits
        return result


def check_fixture(folder, server):
    control = fixture(server, None)
    enabled = fixture(server, package(folder, 'fixture', server))
    print('FIXTURE', control, enabled, flush=True)
    for k, n in [('ads',len(ADS)),('trackers',len(TRACKERS)),('visible',4),
                 ('popup-bad',1),('redirect-bad',1)]:
        assert control[k] == n and enabled[k] == 0, k
    for k, n in [('good',len(GOOD)),('editorial',3),('popup-good',1),('redirect-good',1)]:
        assert control[k] == enabled[k] == n, k
    return ['## Controlled Firefox checks', '',
            'All 4 ad scripts, 2 simulated tracker scripts, 4 ad elements, 1 popup destination '
            'and 1 redirect destination were suppressed. All 9 legitimate controls survived.',
            '', 'This fixture uses a custom loopback block and opt-in redirect protection.']


def visit(driver, host, server, *, settled=False):
    main = driver.current_window_handle
    driver.switch_to.new_window('tab')
    try:
        row = probe(driver, host)
        if settled and row['state'] not in ('timeout', 'browser-error', 'redirect'):
            # Observe normal page updates without interacting with verification pages.
            print('Early sample',host,row['state'],row.get('status'),flush=True)
            time.sleep(18.5)
            try:
                before = urlsplit(driver.current_url).hostname
                sample = driver.execute_script(PROBE)
                row = observation(host,before,sample,urlsplit(driver.current_url).hostname)
            except WebDriverException:
                return {'state':'browser-error'}
        if row['state'] == 'visible':
            row['slots'], row['visible'] = driver.execute_script(SLOTS)
            driver.get(server.home+'/snapshot')
            counts = server.snapshots.get(timeout=8)
            if not counts or not counts['total']:
                row['state'] = 'no-sample'
            else:
                row.update(counts)
        return row
    finally:
        for tab in driver.window_handles:
            if tab != main:
                driver.switch_to.window(tab)
                driver.close()
        driver.switch_to.window(main)


def live(folder, server, *, settled=False):
    sites = ('espn.com', 'stackoverflow.com') if settled else SITES
    assert set(sites) <= {h for _, h in corpus()}
    lines = ['## Live Firefox sample · default settings', '',
             '| Site | Outcome | Ad requests cancelled / seen | Tracker requests cancelled / seen | '
             'Visible slot candidates, control → Fari |',
             '| --- | --- | ---: | ---: | ---: |']
    pairs = []
    with browser(package(folder, 'control', server)) as clean, browser(package(folder, 'fari', server)) as fari:
        assert clean.capabilities['browserVersion'] == fari.capabilities['browserVersion']
        for driver in (clean, fari):
            driver.set_page_load_timeout(30)
        for i, host in enumerate(sites):
            order = [('control', clean), ('fari', fari)]
            rows = {k:visit(d, host, server, settled=settled) for k, d in (order[::-1] if i%2 else order)}
            c, f = rows['control'], rows['fari']
            outcome = verdict(c,f)
            print('OBSERVATION', json.dumps(dict(site=host, outcome=outcome, **rows)), flush=True)
            if outcome != 'pass':
                lines.append(f'| {host} | {outcome} | — | — | — |')
                continue
            assert c['cancelled'] == 0
            pairs.append((c,f))
            lines.append(f"| {host} | pass | {f['adBlocked']}/{f['ad']} | "
                         f"{f['trackerBlocked']}/{f['tracker']} | {c['visible']} → {f['visible']} |")
    lines += ['', f'{len(pairs)} usable pairs. Domain labels are estimates. Visible containers can be empty.']
    for name in ('ad','tracker'):
        total = sum(f[name] for c,f in pairs)
        blocked = sum(f[name+'Blocked'] for c,f in pairs)
        lines.append(f"- {name} requests cancelled {blocked}/{total} · control observed {sum(c[name] for c,f in pairs)}")
    lines.append(f"- Visible slot candidates {sum(c['visible'] for c,f in pairs)} → {sum(f['visible'] for c,f in pairs)}")
    if settled:
        lines.append('Separate 20-second homepage comparison. Both controls must be usable.')
        return lines, len(pairs) == len(sites)
    return lines, len(pairs) >= 3 and all(sum(f[k] for c,f in pairs)>0 for k in ('ad','tracker'))


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--live', action='store_true')
    parser.add_argument('--settled', action='store_true', help='Compare ESPN and Stack Overflow at 20 seconds')
    args = parser.parse_args()
    if args.settled and not args.live:
        parser.error('--settled requires --live')
    with ThreadingHTTPServer(('127.0.0.1',0), Handler) as server, tempfile.TemporaryDirectory() as folder:
        server.home = f'http://localhost:{server.server_port}'
        server.destination = lambda kind: f'http://127.0.0.1:{server.server_port}' if kind=='bad' else server.home
        server.secret = '/'+secrets.token_hex(24)
        server.snapshots = Queue()
        server.hits = set()
        Thread(target=server.serve_forever, daemon=True).start()
        try:
            lines, ok = live(folder, server, settled=args.settled) if args.live else (check_fixture(folder,server), True)
            summary = '\n'.join(lines)
            print(summary, flush=True)
            if os.getenv('GITHUB_STEP_SUMMARY'):
                with open(os.environ['GITHUB_STEP_SUMMARY'],'a') as out:
                    print(summary, file=out)
            if not ok:
                raise RuntimeError('Too few paired pages or missing request category')
        finally:
            server.shutdown()


if __name__ == '__main__':
    main()
