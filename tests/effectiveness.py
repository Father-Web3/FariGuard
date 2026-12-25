"""Ads, trackers, a popup and a redirect on a local page, with and without Fari Guard."""
import json
import os
import tempfile
import time
import zipfile
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread

from selenium import webdriver
from selenium.common.exceptions import WebDriverException
from selenium.webdriver.firefox.options import Options
from selenium.webdriver.support.ui import WebDriverWait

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


def package(folder):
    """The package with redirect blocking on and 127.0.0.1 blocked."""
    target = Path(folder) / 'fixture.xpi'
    with zipfile.ZipFile('dist/FariGuard-firefox.zip') as src, zipfile.ZipFile(target, 'w') as out:
        for name in src.namelist():
            data = src.read(name)
            if name == 'background.js':
                anchor = b'let config=structuredClone(Engine.defaults)'
                assert data.count(anchor) == 1
                data = data.replace(anchor, b"let config={...structuredClone(Engine.defaults),redirects:true,block:['127.0.0.1']}")
            out.writestr(name, data)
    return target


def only_tab(driver):
    """Closes what the extension opened after its install, as its setup page."""
    keep = driver.current_window_handle
    for handle in driver.window_handles:
        if handle != keep:
            driver.switch_to.window(handle)
            driver.close()
    driver.switch_to.window(keep)


def browser(addon, *, allow_muted=False):
    opts = Options()
    if os.getenv('FARI_FIREFOX'):
        opts.binary_location = os.environ['FARI_FIREFOX']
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
            only_tab(driver)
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
    enabled = fixture(server, package(folder))
    print('FIXTURE', control, enabled, flush=True)
    for k, n in [('ads',len(ADS)),('trackers',len(TRACKERS)),('visible',4),
                 ('popup-bad',1),('redirect-bad',1)]:
        assert control[k] == n and enabled[k] == 0, k
    for k, n in [('good',len(GOOD)),('editorial',3),('popup-good',1),('redirect-good',1)]:
        assert control[k] == enabled[k] == n, k
    return ('## Controlled Firefox checks\n\n'
            'All 4 ad scripts, 2 simulated tracker scripts, 4 ad elements, 1 popup destination '
            'and 1 redirect destination were suppressed. All 9 legitimate controls survived.\n\n'
            'This fixture uses a custom loopback block and opt-in redirect protection.')


def main():
    with ThreadingHTTPServer(('127.0.0.1', 0), Handler) as server, tempfile.TemporaryDirectory() as folder:
        server.home = f'http://localhost:{server.server_port}'
        server.destination = lambda kind: f'http://127.0.0.1:{server.server_port}' if kind=='bad' else server.home
        server.hits = set()
        Thread(target=server.serve_forever, daemon=True).start()
        try:
            summary = check_fixture(folder, server)
            print(summary, flush=True)
            if os.getenv('GITHUB_STEP_SUMMARY'):
                with open(os.environ['GITHUB_STEP_SUMMARY'],'a') as out:
                    print(summary, file=out)
        finally:
            server.shutdown()


if __name__ == '__main__':
    main()
