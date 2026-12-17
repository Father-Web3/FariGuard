"""Exercise a temporary installation on an isolated loopback page."""
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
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
            <script src="/pagead/fixture.js"></script><script src="/normal.js"></script>'''
        else:
            mime = 'text/javascript'
            data = b'document.body.dataset.loaded="ok"'
        self.send_response(200)
        self.send_header('Content-Type', mime)
        self.send_header('Cache-Control', 'no-store')
        self.end_headers()
        self.wfile.write(data)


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
        assert addon == '{cf7140b7-59ab-4586-b3d5-f633bf9f31cb}', addon
        driver.refresh()
        WebDriverWait(driver,10).until(lambda d: not d.find_element('css selector','.ad-banner').is_displayed())
        assert driver.find_element('id','news').is_displayed()
        assert '/normal.js' in hits and '/pagead/fixture.js' not in hits, hits
        print('Firefox',driver.capabilities['browserVersion'],'passed network and element hiding checks')
    server.shutdown()
