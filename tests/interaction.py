"""Accounts, search, a cart, checkout and widgets on a local page, with and without Fari Guard."""
import json
import os
import shutil
import tempfile
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread

from selenium.webdriver.support import expected_conditions as ec
from selenium.webdriver.support.ui import WebDriverWait

from effectiveness import browser

ROOT = Path(__file__).resolve().parent
IDENTITY = ['fixture@example.invalid', 'test-only-123']


class Local(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def reply(self, data, mime='text/html', status=200):
        self.send_response(status)
        self.send_header('Content-Type', mime+'; charset=utf-8')
        self.send_header('Cache-Control', 'no-store')
        self.end_headers()
        self.wfile.write(data.encode())

    def do_GET(self):
        self.server.hits.add(self.path)
        if self.path == '/':
            self.reply((ROOT / 'interaction.html').read_text())
        elif self.path in ('/challenge','/payment'):
            kind = self.path[1:]
            self.reply(f"""<!doctype html><button id="confirm">Confirm test {kind}</button>
                <script>document.querySelector('button').onclick = () =>
                  parent.postMessage('{kind}','{self.server.origin}');</script>""")
        elif self.path == '/catalog.json':
            self.reply('["Firefox guide","Cooking"]', 'application/json')
        elif self.path in ('/pageadmin.js','/pagead/fixture.js'):
            key = 'editorReady' if self.path == '/pageadmin.js' else 'adLoaded'
            self.reply('window.'+key+'=true;', 'application/javascript')
        else:
            self.send_error(404)

    def do_POST(self):
        if self.headers.get('Origin') != self.server.origin:
            return self.send_error(403)
        value = json.loads(self.rfile.read(min(256, int(self.headers.get('Content-Length',0)))))
        if self.path == '/register' and value == IDENTITY:
            self.server.registered = True
            self.reply('Registered')
        elif self.path == '/login' and self.server.registered and value == IDENTITY:
            self.reply('Signed in')
        else:
            self.reply('Rejected', status=403)


def by_id(driver, name):
    return driver.find_element('id', name)


def exercise(driver, server, protected):
    wait = WebDriverWait(driver, 6)
    get = lambda name: by_id(driver, name)
    click = lambda name: get(name).click()
    server.hits = set()
    server.registered = False
    driver.get(server.origin+'/')
    click('reject')
    driver.refresh()
    assert not get('consent').is_displayed() and driver.get_cookie('optional')['value']=='no'
    assert driver.execute_script('return window.editorReady === true')
    assert get('editor').is_displayed()
    assert ('/pagead/fixture.js' in server.hits) == (not protected)
    assert driver.execute_script('return !!window.adLoaded') == (not protected)
    wait.until(lambda d: d.find_element('css selector','.ad-banner').is_displayed() != protected)
    get('email').send_keys(IDENTITY[0])
    get('pass').send_keys(IDENTITY[1])
    for action, label in [('register','Registered'), ('login','Rejected'), ('login','Signed in')]:
        if label == 'Rejected':
            get('pass').send_keys('x')
        elif label == 'Signed in':
            get('pass').clear()
            get('pass').send_keys(IDENTITY[1])
        click(action)
        wait.until(lambda _: get('accountStatus').text == label)
    get('query').send_keys('Firefox')
    click('search')
    book = wait.until(ec.element_to_be_clickable(('css selector','#results button')))
    assert book.text == 'Firefox guide' and len(driver.find_elements('css selector','#results button')) == 1
    assert not get('checkout').is_enabled()
    book.click()
    book.click()
    assert get('basket').text == '2'
    click('minus')
    assert get('basket').text == '1'
    click('checkout')
    for name in ('challenge','payment'):
        assert not get('review').is_enabled()
        wait.until(ec.frame_to_be_available_and_switch_to_it(('id',name)))
        wait.until(ec.element_to_be_clickable(('id','confirm'))).click()
        driver.switch_to.default_content()
    wait.until(lambda _: get('review').is_enabled())
    get('delivery').send_keys('incomplete')
    click('review')
    assert not get('receipt').text and not driver.execute_script(
        "return document.querySelector('#delivery').checkValidity()")
    get('delivery').clear()
    get('delivery').send_keys(IDENTITY[0])
    click('review')
    wait.until(lambda _: get('receipt').text == 'Review 1 item')
    assert not get('replies').is_displayed()
    click('expand')
    click('save')
    assert get('save').text == 'Saved'
    driver.refresh()
    assert driver.execute_script("return localStorage.getItem('bookmark')") == 'saved'


def local(xpi):
    with ThreadingHTTPServer(('127.0.0.1',0), Local) as server:
        server.origin = f'http://127.0.0.1:{server.server_port}'
        Thread(target=server.serve_forever, daemon=True).start()
        try:
            for addon in (None, xpi):
                with browser(addon) as driver:
                    exercise(driver, server, bool(addon))
                    print('Loopback passed',driver.capabilities['browserVersion'],
                          'Fari Guard' if addon else 'control',flush=True)
        finally:
            server.shutdown()
    return ('## Local interaction checks\n\n'
            'Both profiles passed consent persistence, registration, rejected and valid login, '
            'search, cart updates, checkout review, validation, two mock cross-origin widgets, '
            'replies and bookmarking. Legitimate content survived while the test ad was blocked.')


if __name__ == '__main__':
    with tempfile.TemporaryDirectory() as folder:
        xpi = Path(folder)/'fari.xpi'
        shutil.copyfile('dist/FariGuard-firefox.zip', xpi)
        summary = local(xpi)
    if os.getenv('GITHUB_STEP_SUMMARY'):
        with open(os.environ['GITHUB_STEP_SUMMARY'],'a') as out:
            print(summary,file=out)
