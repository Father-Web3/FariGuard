"""Paired Firefox interactions. All writes and synthetic account data stay on loopback."""
import argparse
import json
import os
import shutil
import tempfile
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from urllib.parse import urlsplit

from selenium.common.exceptions import WebDriverException, TimeoutException
from selenium.webdriver.common.keys import Keys
from selenium.webdriver.support import expected_conditions as ec
from selenium.webdriver.support.ui import WebDriverWait

from effectiveness import browser

ROOT = Path(__file__).resolve().parent
IDENTITY = ['fixture@example.invalid', 'test-only-123']
SITES = {
    'Python search': 'https://www.python.org/',
    'OpenStreetMap zoom': 'https://www.openstreetmap.org/#map=5/41.7/44.8',
    'GitHub login form': 'https://github.com/',
    'Wikipedia navigation': 'https://en.wikipedia.org/wiki/Firefox',
    'Hacker News discussion': 'https://news.ycombinator.com/',
}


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
    return ['## Local interaction checks','',
            'Both profiles passed consent persistence, registration, rejected and valid login, '
            'search, cart updates, checkout review, validation, two mock cross-origin widgets, '
            'replies and bookmarking. Legitimate content survived while the test ad was blocked.'], True


def public_probe(driver, name, url):
    wait = WebDriverWait(driver, 8)
    phase = 'navigation'

    def visible(selector):
        return wait.until(lambda d: next((e for e in d.find_elements('css selector', selector)
                                          if e.is_displayed()), False))

    host = urlsplit(url).hostname
    try:
        driver.get(url)
        if urlsplit(driver.current_url).hostname != host:
            return 'redirect'
        if driver.execute_script("return !!document.querySelector('#captcha,#challenge-form,#challenge-running')"):
            return 'challenge'
        phase = 'control'
        if name == 'Python search':
            field = visible('#id-search-field')
            field.send_keys('asyncio', Keys.ENTER)
            phase = 'search results'
            wait.until(lambda d: '/search/' in d.current_url)
            visible('ul.list-recent-events li a, .list-recent-events a, main a[href*="asyncio"]')
        elif name == 'OpenStreetMap zoom':
            panel = visible('#map.leaflet-container')
            driver.execute_script('arguments[0].focus()',panel)
            panel.send_keys(Keys.ADD)
            phase = 'zoom'
            wait.until(lambda d: '#map=6/' in d.current_url)
            phase = 'tile'
            visible('img.leaflet-tile-loaded')
        elif name == 'GitHub login form':
            wait.until(lambda d: next((a for a in d.find_elements('css selector','a[href="/login"]')
                                       if a.is_displayed()), False)).click()
            visible('#login_field')
            visible('#password')
        elif name == 'Wikipedia navigation':
            # Resolve both relative and absolute URLs to the same destination.
            phase = 'article link'
            link = wait.until(lambda d: d.execute_script("""
                const candidates = [...document.links].filter(a =>
                  a.origin === location.origin && a.getClientRects().length &&
                  a.pathname === '/wiki/Mozilla' && !a.hash);
                return candidates.find(a=>a.closest('p')) || candidates[0] || null;
            """))
            link.click()
            phase = 'article'
            wait.until(lambda d: urlsplit(d.current_url).path == '/wiki/Mozilla')
            visible('main p, #mw-content-text p, .mw-parser-output p, section p')
            visible('h1, .mw-page-title-main')
        elif name == 'Hacker News discussion':
            link = wait.until(lambda d: d.execute_script('''
                return [...document.querySelectorAll('.subline a[href^="item?id="]')].find(
                  a=>/^[1-9][0-9]*\\s+comments?/i.test(a.innerText.trim()) && a.getClientRects().length
                ) || null;
            '''))
            link.click()
            phase = 'discussion navigation'
            wait.until(lambda d: urlsplit(d.current_url).path == '/item')
            phase = 'comment'
            visible('.comment-tree .commtext')
        else:
            raise ValueError('Unknown probe')
        return 'pass' if urlsplit(driver.current_url).hostname == host else 'redirect'
    except TimeoutException:
        try:
            status = driver.execute_script("return performance.getEntriesByType('navigation')[0]?.responseStatus || 0")
            if name == 'Wikipedia navigation':
                stats = driver.execute_script("""
                  const links = [...document.links].filter(a=>a.origin===location.origin &&
                      a.pathname.startsWith('/wiki/'));
                  return {articles:links.length, status:performance.getEntriesByType('navigation')[0]?.responseStatus,
                          paragraphs:document.querySelectorAll('p').length,
                          target:links.filter(a=>a.pathname==='/wiki/Mozilla').length};
                """)
                print('Wiki diagnostics', stats, flush=True)
            if status >= 400:
                return f'{phase} HTTP {status}'
        except WebDriverException:
            pass
        return f'{phase} timeout'
    except WebDriverException:
        return f'{phase} browser error'


def live(xpi, strict=False):
    lines = ['## Public interactions','', '| Task | Clean | Fari Guard | Outcome |','| --- | --- | --- | --- |']
    passed = review = 0
    with browser(None) as clean, browser(xpi) as fari:
        assert clean.capabilities['browserVersion'] == fari.capabilities['browserVersion']
        for driver in (clean, fari):
            driver.set_page_load_timeout(30)
        print('Firefox', clean.capabilities['browserVersion'])
        for i, (name,url) in enumerate(SITES.items()):
            profiles = [('clean',clean),('fari',fari)]
            results = {mode:public_probe(driver,name,url) for mode,driver in profiles[::(-1 if i%2 else 1)]}
            a,b = results['clean'],results['fari']
            outcome = 'inconclusive' if a != 'pass' else 'pass' if b == 'pass' else 'review'
            passed += outcome == 'pass'
            review += outcome == 'review'
            lines.append(f'| {name} | {a} | {b} | {outcome} |')
            print(lines[-1], flush=True)
    lines.extend(['', f'{passed} of {len(SITES)} pairs passed. {review} need review. '
                  f'{len(SITES)-passed-review} were inconclusive.'])
    return lines, passed >= (len(SITES) if strict else 3) and review == 0


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--live', action='store_true')
    parser.add_argument('--strict', action='store_true', help='Require all public comparisons to pass')
    args = parser.parse_args()
    if args.strict and not args.live:
        parser.error('--strict requires --live')
    with tempfile.TemporaryDirectory() as folder:
        xpi = Path(folder)/'fari.xpi'
        shutil.copyfile('dist/FariGuard-firefox.zip', xpi)
        lines, passed = live(xpi, args.strict) if args.live else local(xpi)
    if os.getenv('GITHUB_STEP_SUMMARY'):
        with open(os.environ['GITHUB_STEP_SUMMARY'],'a') as out:
            print('\n'.join(lines),file=out)
    if not passed:
        raise RuntimeError('Review flagged interactions or insufficient usable pairs')
