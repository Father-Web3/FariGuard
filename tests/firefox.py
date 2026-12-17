"""Exercise a temporary installation on an isolated loopback page."""
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
import json
import uuid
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
origin_id = str(uuid.uuid4())
options = Options()
options.set_preference('extensions.webextensions.uuids', json.dumps({addon_id:origin_id}))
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
        assert addon == '{cf7140b7-59ab-4586-b3d5-f633bf9f31cb}', addon
        driver.refresh()
        WebDriverWait(driver,10).until(lambda d: not d.find_element('css selector','.ad-banner').is_displayed())
        assert driver.find_element('id','news').is_displayed()
        assert '/normal.js' in hits and '/pagead/fixture.js' not in hits, hits
        print('Firefox',driver.capabilities['browserVersion'],'passed network and element hiding checks')
        assert '/fixture-tracker.js' in hits
        driver.get('moz-extension://' + origin_id + '/settings.html')
        wait = WebDriverWait(driver, 15)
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
