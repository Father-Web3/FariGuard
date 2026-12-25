"""Firefox with a disposable copy of Fari Guard, for tests that need a real browser.

    with Fox({'news.test/': '<h1>News</h1><script src="https://ads.test/a.js"></script>'}) as fox:
        fox.driver.get('http://news.test/')
        fox.background('return (await browser.storage.local.get()).config')

Firefox sends every request to a proxy in this file, so any address can be
served, the list publishers' included, over http and https. `pages` maps
'host/path' to a body, a (type, body) pair, a status number, None (the
connection is dropped, as when offline) or a function that gets the request and
returns one of those. Change it at any time. `hits` holds what was asked for.

WebDriver can't reach an extension's own pages. So the copy gets one more
script, which runs what a test asks for: background(js) in the background page,
page('settings', js) in an open page of the extension.

FARI_FIREFOX names the Firefox to use, and FARI_PACKAGE another ZIP.
"""
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Condition, Thread
from urllib.parse import parse_qs, urlsplit
import json
import os
import re
import shutil
import socketserver
import ssl
import subprocess
import sys
import tempfile
import time
import zipfile

from selenium import webdriver
from selenium.webdriver.firefox.options import Options

ROOT = Path(__file__).resolve().parents[2]
ADDON = '{cf7140b7-59ab-4586-b3d5-f633bf9f31cb}'
TYPES = {'js': 'text/javascript', 'txt': 'text/plain', 'json': 'application/json', 'css': 'text/css', 'gif': 'image/gif'}

# Without the tab a new install opens, unless a test is about it (setup=True).
# Fari Guard is then where it is after someone closed that tab.
SKIP = '{const create=browser.tabs.create;browser.tabs.create=(o,...x)=>String(o?.url).endsWith("/setup.html")?Promise.resolve({}):create.call(browser.tabs,o,...x);}'

PROBE = r'''
(async()=>{
  const wait=ms=>new Promise(done=>setTimeout(done,ms)), run=Object.getPrototypeOf(async()=>{}).constructor;
  const page=location.pathname.includes('_generated_background_page')?'background':location.pathname.slice(1).replace('.html','');
  let who='';
  for(;;) {
    let job=null;
    try {
      who||=await (await fetch(control+'hello?page='+page)).text();
      job=await (await fetch(control+'next?who='+who,{cache:'no-store'})).json();
    } catch {await wait(100);}
    if(!job) continue;
    let reply;
    try {reply={value:await new run(job.js)()};} catch(e) {reply={error:String(e?.message||e)};}
    await fetch(control+'done?id='+job.id,{method:'POST',body:JSON.stringify(reply)}).catch(()=>{});
  }
})();
'''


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


def version_of(binary):
    """From the file next to the browser: Firefox 140 can crash on a Mac when it
    is started only to name its version."""
    folder = Path(binary).resolve().parent
    for place in (folder, folder.parent / 'Resources'):
        if (place / 'application.ini').is_file():
            return re.search(r'^Version=(.+)$', (place / 'application.ini').read_text(), re.M).group(1)
    return ''


class Fox:
    def __init__(self, pages=None, package=None, files=None, change=None, storage=None, prefs=None, profile=None, install=True, setup=False):
        """files: replaces or adds files in the copy. change(name, text): edits
        its text files. storage: what storage.local holds before the first start.
        profile: a folder to keep, for a second start with the same data.
        setup: a new install opens its page (setup.html), as it does for people."""
        self.pages, self.hits = pages if pages is not None else {}, []
        self.package = Path(package or os.environ.get('FARI_PACKAGE') or ROOT / 'dist' / 'FariGuard-firefox.zip')
        self.files, self.change, self.storage, self.prefs, self.profile = files or {}, change, storage, prefs or {}, profile
        self.install, self.setup = install, setup
        self.jobs, self.replies, self.known, self.ready, self.number, self.turns = {}, {}, [], Condition(), 0, {}

    # ---------- Serving ----------
    def answer(self, request):
        """What `pages` says about a request: by its full address first."""
        key = request.host + request.path
        for name in (request.url, key, request.host + '/*', '*'):
            if name in self.pages:
                found = self.pages[name]
                return found(request) if callable(found) else found
        return ('text/javascript', 'window.loaded=(window.loaded||0)+1;') if request.path.endswith('.js') else 404

    def serve(self):
        fox, context = self, certificate(self.folder)

        class Handler(BaseHTTPRequestHandler):
            protocol_version = 'HTTP/1.1'
            tunnel = None

            def log_message(self, *args):
                pass

            def do_CONNECT(self):
                self.send_response(200, 'Connection established')
                self.end_headers()
                self.tunnel = self.path.rsplit(':', 1)[0]
                self.connection = context.wrap_socket(self.connection, server_side=True)
                self.rfile, self.wfile = self.connection.makefile('rb'), socketserver._SocketWriter(self.connection)
                self.close_connection = False

            def reply(self, status, kind, body, extra=()):
                data = body if isinstance(body, bytes) else body.encode()
                self.send_response(status)
                for name, value in (('Content-Type', kind), ('Content-Length', str(len(data))), *({'Cache-Control': 'no-store'} | dict(extra)).items()):
                    self.send_header(name, value)
                self.end_headers()
                if self.command != 'HEAD':
                    self.wfile.write(data)

            def do_GET(self):
                body = self.rfile.read(int(self.headers.get('Content-Length') or 0))
                if self.path.startswith('/') and not self.tunnel:
                    return self.control(body)
                url = 'https://' + self.tunnel + self.path if self.tunnel else self.path
                request = Request(self.command, url, self.headers, body)
                fox.hits.append(url)
                found = fox.answer(request)
                if found is None:
                    self.close_connection = True
                    return self.connection.close()
                if isinstance(found, int):
                    return self.reply(found, 'text/plain', '')
                if isinstance(found, (str, bytes)):
                    kind = TYPES.get(request.path.rsplit('.', 1)[-1], 'text/html')
                    found = (kind, found)
                if len(found) == 3:  # status, headers, body
                    headers = dict(found[1])
                    return self.reply(found[0], headers.pop('Content-Type', 'text/plain'), found[2], headers.items())
                kind, data = found
                self.reply(200, kind + ('; charset=utf-8' if kind.startswith('text/') else ''), data)
            do_POST = do_HEAD = do_GET

            def control(self, body):
                """The extension's own test script, asking for something to run."""
                parts = urlsplit(self.path)
                query = parse_qs(parts.query)
                if parts.path == '/hello':
                    with fox.ready:
                        page = query['page'][0]
                        n = sum(k.split(':')[0] == page for k in fox.known) + 1
                        name = page if n == 1 else f'{page}:{n}'
                        # A background page that started again keeps its name.
                        if page == 'background':
                            name = page
                            fox.turns[page] = fox.turns.get(page, 0) + 1
                        fox.known.append(name)
                        fox.jobs.setdefault(name, [])
                        fox.ready.notify_all()
                    return self.reply(200, 'text/plain', name)
                if parts.path == '/next':
                    with fox.ready:
                        who = query['who'][0]
                        queue, turn = fox.jobs.setdefault(who, []), fox.turns.get(who, 0)
                        fox.ready.wait_for(lambda: queue or fox.closed or fox.turns.get(who, 0) != turn, timeout=10)
                        job = queue.pop(0) if queue and fox.turns.get(who, 0) == turn else None
                    return self.reply(200, 'application/json', json.dumps(job))
                if parts.path == '/done':
                    with fox.ready:
                        fox.replies[int(query['id'][0])] = json.loads(body)
                        fox.ready.notify_all()
                return self.reply(200, 'text/plain', '')

        class Server(ThreadingHTTPServer):
            daemon_threads = True

            def handle_error(self, request, client_address):
                pass  # a closed tab drops its connection; that's expected

        self.closed = False
        self.server = Server(('127.0.0.1', 0), Handler)
        self.port = self.server.server_port
        Thread(target=self.server.serve_forever, daemon=True).start()

    # ---------- The copy ----------
    def copy(self):
        target = Path(self.folder) / f'copy-{self.number}.xpi'
        self.number += 1
        with zipfile.ZipFile(self.package) as src, zipfile.ZipFile(target, 'w') as out:
            for name in dict.fromkeys([*src.namelist(), *self.files]):
                data = self.files.get(name)
                data = src.read(name) if data is None else data.encode() if isinstance(data, str) else data
                if name == 'manifest.json':
                    manifest = json.loads(data)
                    manifest['background']['scripts'].append('probe.js')
                    if self.storage is not None:
                        manifest['background']['scripts'].insert(0, 'seed.js')
                    if not self.setup:
                        manifest['background']['scripts'].insert(0, 'no-setup.js')
                    manifest['content_security_policy'] = "script-src 'self' 'unsafe-eval'; object-src 'self'; frame-ancestors 'self'"
                    data = json.dumps(manifest).encode()
                elif name.endswith('.html'):
                    data = data.replace(b'</body>', b'<script src="probe.js" defer></script></body>')
                if self.change and name.rsplit('.', 1)[-1] in ('js', 'json', 'html', 'css', 'txt', 'dat'):
                    data = self.change(name, data.decode()).encode()
                out.writestr(name, data)
            out.writestr('probe.js', f'const control="http://127.0.0.1:{self.port}/";' + PROBE)
            if not self.setup:
                out.writestr('no-setup.js', SKIP)
            if self.storage is not None:
                # Reads wait until the data is there, as if it had always been.
                out.writestr('seed.js', '''(()=>{const area=browser.storage.local, get=area.get.bind(area), first=area.get('seeded').then(({seeded})=>
                  seeded||area.set({...''' + json.dumps(self.storage) + ''',seeded:true}));area.get=async keys=>{await first;return get(keys);};})();''')
        return target

    def __enter__(self):
        self.folder = tempfile.mkdtemp()
        self.serve()
        try:
            self.start()
        except BaseException:
            self.__exit__()
            raise
        return self

    def start(self):
        options = Options()
        if os.environ.get('FARI_HEADED') != '1':
            options.add_argument('-headless')
        if os.environ.get('FARI_FIREFOX'):
            options.binary_location = os.environ['FARI_FIREFOX']
        options.accept_insecure_certs = True
        if self.profile:
            options.add_argument('-profile')
            options.add_argument(str(self.profile))
        # Here, Firefox 140 runs content scripts only in a process that was there
        # before the extension. So it gets one process, with a page in it.
        binary = os.environ.get('FARI_FIREFOX')
        old = binary and version_of(binary).startswith('140.')
        for name, value in {
                **({'fission.autostart': False, 'dom.ipc.processPrelaunch.enabled': False} if old else {}),
                'network.proxy.type': 1, 'network.proxy.http': '127.0.0.1', 'network.proxy.http_port': self.port,
                'network.proxy.ssl': '127.0.0.1', 'network.proxy.ssl_port': self.port, 'dom.security.https_first': False,
                'extensions.webextensions.keepStorageOnUninstall': True, 'extensions.webextensions.keepUuidOnUninstall': True,
                'network.captive-portal-service.enabled': False, 'network.connectivity-service.enabled': False,
                'browser.safebrowsing.malware.enabled': False, 'browser.safebrowsing.phishing.enabled': False,
                # A mouse, also on a computer without one, where old versions name a touch screen.
                'ui.primaryPointerCapabilities': 6, 'ui.allPointerCapabilities': 6,
                'dom.disable_open_during_load': False, 'privacy.trackingprotection.annotate_channels': False, **self.prefs}.items():
            options.set_preference(name, value)
        self.driver = webdriver.Firefox(options=options)
        self.version = self.driver.capabilities['browserVersion']
        if old:
            self.driver.get(f'http://127.0.0.1:{self.port}/')
        if self.install:
            self.add()

    def add(self):
        """Installs the copy, or installs it again."""
        self.driver.install_addon(str(self.copy()), temporary=True)
        # A background page from before is gone. It gets no more to do.
        with self.ready:
            self.turns['background'] = self.turns.get('background', 0) + 1
            self.ready.notify_all()
        self.background('return true')

    def __exit__(self, *error):
        self.closed = True
        with self.ready:
            self.ready.notify_all()
        if getattr(self, 'driver', None):
            self.driver.quit()
        self.server.shutdown()
        self.server.server_close()
        shutil.rmtree(self.folder, ignore_errors=True)

    # ---------- Asking the extension ----------
    def run(self, who, js, timeout=30):
        """Runs the body of an async function there and returns what it returns."""
        with self.ready:
            self.number += 1
            number = self.number
            self.jobs.setdefault(who, []).append({'id': number, 'js': js})
            self.ready.notify_all()
            if not self.ready.wait_for(lambda: number in self.replies, timeout):
                raise TimeoutError(f'{who} did not answer: {js[:200]}')
            reply = self.replies.pop(number)
        if 'error' in reply:
            raise RuntimeError(reply['error'])
        return reply.get('value')

    def background(self, js, timeout=30):
        return self.run('background', js, timeout)

    page = run

    def restart(self):
        """Starts the background page again on the same storage, as the next
        start of the browser does."""
        turn = self.turns['background']
        with self.ready:
            # Not run(): on a slow computer the page is gone before it can answer.
            self.number += 1
            self.jobs.setdefault('background', []).append({'id': self.number, 'js': 'setTimeout(()=>location.reload(),20)'})
            self.ready.notify_all()
            if not self.ready.wait_for(lambda: self.turns['background'] > turn, 20):
                raise TimeoutError('the background page did not start again')

    def open(self, page, active=True):
        """Opens settings.html, or popup.html beside the page in front. Returns
        the name to use with page()."""
        before = len(self.known)
        self.background(f'await browser.tabs.create({{url:browser.runtime.getURL({json.dumps(page)}),active:{json.dumps(active)}}});')
        with self.ready:
            if not self.ready.wait_for(lambda: len(self.known) > before, 20):
                raise TimeoutError(page + ' did not open')
            return self.known[-1]

    def until(self, check, seconds=10, every=0.05):
        """Waits until check() gives something true, and returns it."""
        end = time.time() + seconds
        while True:
            found = check()
            if found or time.time() > end:
                return found
            time.sleep(every)
