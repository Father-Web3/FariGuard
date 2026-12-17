"""Exercise a temporary installation on an isolated loopback page."""
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
import json
import zipfile
import shutil
import tempfile
from selenium import webdriver
from selenium.webdriver.firefox.options import Options
from selenium.webdriver.support.ui import WebDriverWait

hits = []


class Fixture(BaseHTTPRequestHandler):
    def do_GET(self):
        hits.append(self.path)
        if self.path == '/':
            mime = 'text/html'
            data = b'''<!doctype html><div class="ad-banner">ad</div><div id="news">news</div>
            <div class="sponsor-box">sponsor</div>
            <script src="/pagead/fixture.js"></script><script src="/normal.js"></script>
            <script src="/fixture-tracker.js"></script>'''
        else:
            mime = 'text/javascript'
            data = b'document.body.dataset.loaded="ok"'
        self.send_response(200)
        self.send_header('Content-Type', mime)
        self.send_header('Cache-Control', 'no-store')
        self.end_headers()
        self.wfile.write(data)


addon_id = '{cf7140b7-59ab-4586-b3d5-f633bf9f31cb}'
options = Options()
options.add_argument('-headless')
with ThreadingHTTPServer(('127.0.0.1', 0), Fixture) as server, tempfile.TemporaryDirectory() as td:
    Thread(target=server.serve_forever, daemon=True).start()
    url = 'http://127.0.0.1:%d/' % server.server_port
    with webdriver.Firefox(options=options) as driver:
        driver.get(url)
        assert '/pagead/fixture.js' in hits and '/normal.js' in hits, hits
        assert driver.find_element('css selector','.ad-banner').is_displayed()
        hits.clear()
        xpi = shutil.copyfile('dist/FariGuard.zip', Path(td)/'test.xpi')
        addon = driver.install_addon(str(xpi), temporary=True)
        assert addon == addon_id, addon
        driver.refresh()
        WebDriverWait(driver,10).until(lambda d: not d.find_element('css selector','.ad-banner').is_displayed())
        assert driver.find_element('id','news').is_displayed()
        assert '/normal.js' in hits and '/pagead/fixture.js' not in hits, hits
        print('Firefox',driver.capabilities['browserVersion'],'passed network and element hiding checks')
        assert '/fixture-tracker.js' in hits
        # WebDriver cannot navigate directly to extension URLs. Test the unmodified
        # release above, then let Firefox open the settings tab for a disposable copy.
        driver.uninstall_addon(addon)
        test_copy = Path(td) / 'ui-test.xpi'
        with zipfile.ZipFile(xpi) as src, zipfile.ZipFile(test_copy,'w') as out:
            for name in src.namelist():
                data = src.read(name)
                if name == 'manifest.json':
                    manifest = json.loads(data)
                    manifest['background']['scripts'].append('open-settings.js')
                    data = json.dumps(manifest)
                out.writestr(name,data)
            out.writestr('open-settings.js',
                         'browser.runtime.onInstalled.addListener(() => browser.runtime.openOptionsPage());')
        previous = set(driver.window_handles)
        driver.install_addon(str(test_copy), temporary=True)
        wait = WebDriverWait(driver, 15)
        opened = wait.until(lambda d: set(d.window_handles) - previous)
        driver.switch_to.window(opened.pop())
        wait.until(lambda d: len(d.find_elements('css selector', '#sources .row')) == 4)
        driver.find_element('css selector','#advanced summary').click()
        driver.find_element('id','customRules').send_keys(
            '/fixture-tracker.js$script\n127.0.0.1##.sponsor-box\n127.0.0.1#@#.ad-banner')
        driver.find_element('id','saveRules').click()
        wait.until(lambda d: '3 active' in d.find_element('id','report').text)
        hits.clear()
        driver.get(url)
        wait.until(lambda d: not d.find_element('css selector','.sponsor-box').is_displayed())
        assert driver.find_element('css selector','.ad-banner').is_displayed()
        assert '/fixture-tracker.js' not in hits and '/normal.js' in hits, hits
        print('Firefox passed settings, custom network rules and cosmetic exception checks')
    server.shutdown()
