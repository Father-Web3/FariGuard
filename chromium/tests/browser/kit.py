"""Chrome with a disposable copy of Fari Guard, for tests that need a real browser.

    with Chrome({'news.test/': '<h1>News</h1><script src="https://ads.test/a.js"></script>'}) as chrome:
        page = chrome.tab('https://news.test/')
        chrome.ask('return (await chrome.storage.local.get()).config')
        chrome.open('settings.html').click('#save')

Chrome sends every address to a server in this file, the list publishers'
included, over http and https. `pages` maps 'host/path' to a body, a
(type, body) pair, a (status, headers, body) triple, a status number, None (the
connection is dropped, as when offline) or a function that gets the request and
returns one of those. Change it at any time. `hits` holds what was asked for.

FARI_CHROME names the browser to use, as in chrome.py, and FARI_PACKAGE another
unpacked folder.
"""
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from urllib.parse import parse_qs, urlsplit
import asyncio
import json
import os
import shutil
import ssl
import subprocess
import sys
import tempfile
import time

from playwright.sync_api import Error, TimeoutError as Late, sync_playwright

EXT = Path(__file__).resolve().parents[2] / 'dist' / 'unpacked'
TYPES = {'js': 'text/javascript', 'txt': 'text/plain', 'json': 'application/json', 'css': 'text/css', 'gif': 'image/gif'}

# Without the tab a new install opens, unless a test is about it (setup=True).
# Fari Guard is then where it is after someone closed that tab.
SKIP = '{const create=chrome.tabs.create;chrome.tabs.create=(o,...x)=>String(o?.url).endsWith("/setup.html")?Promise.resolve({}):create.call(chrome.tabs,o,...x);}'

failed = []


def check(ok, label):
    print(('PASS ' if ok else 'FAIL ') + label, flush=True)
    if not ok:
        failed.append(label)


def finish():
    """Ends a test file: exit code 1 when a check failed."""
    sys.exit(1 if failed else 0)


def certificate(folder):
    key, cert = Path(folder) / 'key.pem', Path(folder) / 'cert.pem'
    subprocess.run(['openssl', 'req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', str(key), '-out', str(cert),
                    '-days', '2', '-subj', '/CN=fari.test'], check=True, capture_output=True)
    context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    context.minimum_version = ssl.TLSVersion.TLSv1_2
    context.load_cert_chain(cert, key)
    return context


class Request:
    def __init__(self, method, url, headers, body):
        self.method, self.url, self.headers, self.body = method, url, headers, body
        parts = urlsplit(url)
        self.scheme, self.host, self.path, self.query = parts.scheme, parts.hostname, parts.path, parse_qs(parts.query)


class Chrome:
    def __init__(self, pages=None, package=None, files=None, change=None, storage=None, args=(), profile=None, without=(), setup=False):
        """files: replaces or adds files in the copy. change(name, text): edits
        its text files. storage: what storage.local holds before the first start.
        profile: a folder to keep, for a second start with the same data.
        without: options Playwright gives Chrome that this test can't have.
        setup: a new install opens its page (setup.html), as it does for people."""
        self.pages, self.hits = pages if pages is not None else {}, []
        self.package = Path(package or os.environ.get('FARI_PACKAGE') or EXT)
        self.files, self.change, self.storage, self.args = files or {}, change, storage, list(args)
        self.without, self.setup = list(without), setup
        self.folder = Path(tempfile.mkdtemp())
        self.profile, self.copy = Path(profile or self.folder / 'profile'), self.folder / 'copy'

    # ---------- Serving ----------
    def answer(self, request):
        """What `pages` says about a request: by its full address first."""
        for name in (request.url, request.host + request.path, request.host + '/*', '*'):
            if name in self.pages:
                found = self.pages[name]
                return found(request) if callable(found) else found
        return ('text/javascript', 'window.loaded=(window.loaded||0)+1;') if request.path.endswith('.js') else 404

    def serve(self, context=None):
        chrome, scheme = self, 'https' if context else 'http'

        class Handler(BaseHTTPRequestHandler):
            protocol_version = 'HTTP/1.1'

            def log_message(self, *args):
                pass

            def reply(self, status, kind, body, extra=()):
                data = body if isinstance(body, bytes) else body.encode()
                self.send_response(status)
                for name, value in {'Content-Type': kind, 'Content-Length': str(len(data)), 'Cache-Control': 'no-store', **dict(extra)}.items():
                    self.send_header(name, value)
                self.end_headers()
                if self.command != 'HEAD':
                    self.wfile.write(data)

            def do_GET(self):
                body = self.rfile.read(int(self.headers.get('Content-Length') or 0))
                request = Request(self.command, f"{scheme}://{self.headers['Host']}{self.path}", self.headers, body)
                # Chrome asks this by itself now and then.
                if not request.url.startswith('https://accounts.google.com/ListAccounts'):
                    chrome.hits.append(request.url)
                found = chrome.answer(request)
                if found is None:
                    self.close_connection = True
                    return self.connection.close()
                if isinstance(found, int):
                    return self.reply(found, 'text/plain', '')
                if isinstance(found, (str, bytes)):
                    found = (TYPES.get(request.path.rsplit('.', 1)[-1], 'text/html'), found)
                if len(found) == 3:  # status, headers, body
                    headers = dict(found[1])
                    return self.reply(found[0], headers.pop('Content-Type', 'text/plain'), found[2], headers.items())
                kind, data = found
                self.reply(200, kind + ('; charset=utf-8' if kind.startswith('text/') else ''), data)
            do_POST = do_HEAD = do_GET

        class Server(ThreadingHTTPServer):
            daemon_threads = True

            def handle_error(self, request, client_address):
                pass  # a closed tab drops its connection; that's expected

        server = Server(('127.0.0.1', 0), Handler)
        if context:
            server.socket = context.wrap_socket(server.socket, server_side=True)
        Thread(target=server.serve_forever, daemon=True).start()
        return server

    # ---------- The copy ----------
    def make(self):
        """Writes the copy. After start(), this replaces its files under the
        running browser, as unpacking a newer version over it does."""
        shutil.rmtree(self.copy, ignore_errors=True)
        shutil.copytree(self.package, self.copy)
        for name, data in self.files.items():
            (self.copy / name).parent.mkdir(parents=True, exist_ok=True)
            (self.copy / name).write_bytes(data.encode() if isinstance(data, str) else data)
        if self.change:
            for file in self.copy.rglob('*'):
                if file.suffix in ('.js', '.json', '.html', '.css', '.txt', '.dat') and file.is_file():
                    text = file.read_text()
                    after = self.change(str(file.relative_to(self.copy)), text)
                    if after != text:
                        file.write_text(after)
        if self.storage is not None:
            # Reads wait until the data is there, as if it had always been.
            (self.copy / 'seed.js').write_text('''(()=>{const area=chrome.storage.local, get=area.get.bind(area), first=area.get('seeded').then(({seeded})=>
              seeded||area.set({...''' + json.dumps(self.storage) + ''',seeded:true}));area.get=async keys=>{await first;return get(keys);};})();''')
            worker = self.copy / 'background.js'
            worker.write_text("importScripts('seed.js');" + worker.read_text())
        if not self.setup:
            worker = self.copy / 'background.js'
            worker.write_text(SKIP + worker.read_text())

    def __enter__(self):
        self.servers = [self.serve(), self.serve(certificate(self.folder))]
        self.driver = sync_playwright().start()
        try:
            self.make()
            self.start()
        except BaseException:
            self.__exit__()
            raise
        return self

    def start(self):
        """Starts the browser, or starts it again after stop()."""
        http, https = (server.server_port for server in self.servers)
        headed = os.environ.get('FARI_HEADED') == '1'
        options = dict(headless=not headed, ignore_default_args=self.without, args=[
            f'--disable-extensions-except={self.copy}', f'--load-extension={self.copy}', '--no-proxy-server',
            f'--host-resolver-rules=MAP *:80 127.0.0.1:{http},MAP *:443 127.0.0.1:{https},MAP * 127.0.0.1',
            # A mouse, also on a computer without one, where old versions name a touch screen.
            '--blink-settings=primaryHoverType=2,availableHoverTypes=2,primaryPointerType=4,availablePointerTypes=4',
            '--ignore-certificate-errors', '--no-first-run', *self.args])
        if os.environ.get('FARI_CHROME'):
            options['executable_path'] = os.environ['FARI_CHROME']
            # Older versions load extensions only in the new headless mode,
            # which Playwright doesn't ask for with a browser of your own.
            options['headless'] = False
            if not headed:
                options['args'].append('--headless=new')
        else:
            options['channel'] = 'chromium'
        # Now and then Chrome 145 doesn't start at all. It gets one more try.
        try:
            self.context = self.driver.chromium.launch_persistent_context(str(self.profile), timeout=30000, **options)
        except Late:
            print('NOTE Chrome did not start within 30 seconds: started it again', flush=True)
            self.context = self.driver.chromium.launch_persistent_context(str(self.profile), timeout=60000, **options)
        self.version = self.context.browser.version if self.context.browser else ''
        worker = self.context.service_workers[0] if self.context.service_workers else self.context.wait_for_event('serviceworker', timeout=20000)
        self.id = worker.url.split('/')[2]
        self.asking = self.open('settings.html')
        if self.storage is not None:
            self.until(lambda: self.ask("return (await chrome.storage.local.get('seeded')).seeded"), 20)
            self.asking.reload()
        self.ready()

    def stop(self):
        self.context.close()

    def __exit__(self, *error):
        try:
            if getattr(self, 'context', None):
                self.context.close()
        except Error:
            pass
        self.driver.stop()
        for server in self.servers:
            server.shutdown()
            server.server_close()
        shutil.rmtree(self.folder, ignore_errors=True)

    # ---------- Asking the extension ----------
    def ready(self):
        """Waits until the worker has made its first rules."""
        return self.until(lambda: ((self.send({'action': 'info'}) or {}).get('rules') or {}).get('used'), 20)

    def send(self, message):
        """Sends the worker a message from a page of the extension."""
        return self.asking.evaluate('m=>chrome.runtime.sendMessage(m)', message)

    def ask(self, js):
        """Runs the body of an async function in a page of the extension. That
        page can use every chrome.* interface the worker can."""
        return self.asking.evaluate(f'async()=>{{{js}}}')

    def worker(self, js):
        """The same in the worker itself, for what only it knows. Wakes it first,
        because a worker that is stopped never answers. Now and then Playwright
        loses touch with a worker that does work. Then this asks it directly."""
        self.send({'action': 'info'})
        self.asking.wait_for_timeout(50)  # lets Playwright see a new worker
        # Playwright waits for a worker without end, so the limit is set below its surface.
        answer = self.context.service_workers[-1]._impl_obj.evaluate(f'async()=>{{{js}}}', None)
        try:
            return self.asking._sync(asyncio.wait_for(answer, 30))
        except TimeoutError:
            print('NOTE the worker did not answer Playwright within 30 seconds: asked it directly', flush=True)
        return self.direct(js)

    def direct(self, js):
        """Asks the worker past Playwright."""
        self.send({'action': 'info'})
        cdp, said = self.context.browser.new_browser_cdp_session(), []
        cdp.on('Target.receivedMessageFromTarget', lambda e: said.append(json.loads(e['message'])))
        target = next(t for t in cdp.send('Target.getTargets')['targetInfos'] if t['type'] == 'service_worker' and self.id in t['url'])
        session = cdp.send('Target.attachToTarget', {'targetId': target['targetId'], 'flatten': False})['sessionId']
        cdp.send('Target.sendMessageToTarget', {'sessionId': session, 'message': json.dumps({'id': 1, 'method': 'Runtime.evaluate', 'params': {
            'expression': f'(async()=>{{{js}}})()', 'awaitPromise': True, 'returnByValue': True}})})
        answer = self.until(lambda: self.asking.wait_for_timeout(50) or next((m for m in said if m.get('id') == 1), None), 30)
        cdp.detach()
        if not answer or 'exceptionDetails' in answer.get('result', {}):
            raise RuntimeError(f'The worker did not answer: {answer}')
        return answer['result']['result'].get('value')

    def sleep_worker(self):
        """Stops the worker, as Chrome does after 30 quiet seconds."""
        cdp = self.context.new_cdp_session(self.asking)
        cdp.send('ServiceWorker.enable')
        cdp.send('ServiceWorker.stopAllWorkers')
        cdp.detach()

    def open(self, name):
        """Opens a page of the extension in a new tab."""
        page = self.context.new_page()
        page.goto(f'chrome-extension://{self.id}/{name}')
        return page

    def popup(self, address):
        """Opens the popup's page for the tab whose address starts like this."""
        page = self.context.new_page()
        page.add_init_script('const find=chrome.tabs.query.bind(chrome.tabs);chrome.tabs.query=async()=>'
                             f'(await find({{}})).filter(t=>(t.url||"").startsWith({json.dumps(address)})).slice(0,1);')
        page.goto(f'chrome-extension://{self.id}/popup.html')
        return page

    def tab(self, address):
        page = self.context.new_page()
        page.goto(address)
        return page

    def until(self, check, seconds=10, every=0.05):
        """Waits until check() gives something true, and returns it."""
        end = time.time() + seconds
        while True:
            found = check()
            if found or time.time() > end:
                return found
            time.sleep(every)
