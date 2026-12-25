"""Install Fari Guard in Firefox for Android on an emulator and check it filters.

Needs adb running as root (`adb root`) with one emulator that has Firefox for
Android (org.mozilla.firefox, or FARI_ANDROID_PACKAGE) set as the debug app,
and `adb reverse tcp:PORT tcp:PORT`. geckodriver copies its configuration
onto the device and changes its owner, which needs root. Run by .github/workflows/android.yml.

Firefox for Android leaves thirdParty and incognito out of request details,
so this checks Fari Guard's own third-party decision end to end: a rule
marked $third-party must block a request to another host and leave a
same-host request alone. It also chooses another language in Settings, which
is a page of its own there.
"""
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
import base64
import json
import os
import shutil
import socket
import subprocess
import sys
import tempfile
import time
import zipfile
from selenium import webdriver
from selenium.webdriver.firefox.options import Options

PORT = int(os.environ.get('FARI_ANDROID_PORT', '8765'))
PACKAGE = os.environ.get('FARI_ANDROID_PACKAGE', 'org.mozilla.firefox')
# The emulator reaches this computer as 10.0.2.2, and as localhost through
# adb reverse: two different hosts for the same server.
PAGE_HOST, OTHER_HOST = f'10.0.2.2:{PORT}', f'localhost:{PORT}'
hits = []

PAGE = f'''<!doctype html><meta charset="utf-8"><title>Fari Guard Android check</title>
<p id="state">loading</p>
<script src="http://{PAGE_HOST}/first/fari-tp-check.js"></script>
<script src="http://{OTHER_HOST}/third/fari-tp-check.js"></script>
<script src="http://{PAGE_HOST}/plain/fari-block-check.js"></script>
<script src="http://{PAGE_HOST}/plain/fari-allowed.js"></script>
<script>setTimeout(()=>fetch("/page-done"),500)</script>'''


class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        hits.append(self.path)
        if self.path.startswith('/page'):
            body, kind = PAGE.encode(), 'text/html'
        elif self.path.endswith('.js'):
            body, kind = b'void 0;', 'text/javascript'
        else:
            body, kind = b'ok', 'text/plain'
        self.send_response(200)
        self.send_header('Content-Type', kind)
        self.send_header('Cache-Control', 'no-store')
        self.send_header('Access-Control-Allow-Origin', '*')
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *args):
        pass


# Chooses Georgian in the language menu of Settings and then English again.
# Resolves to 'ok', or to what went wrong.
LANGUAGE = '''(async()=>{
  const until=async(what,test)=>{for(let i=0;i<150;i++) {if(await test()) return;await new Promise(done=>setTimeout(done,100));} throw Error(what);};
  const menu=document.getElementById('language'), heading=document.querySelector('nav a, nav button'), box=()=>menu.getBoundingClientRect();
  await until('not-loaded',()=>menu.options.length===12 && !document.getElementById('save').disabled);
  const english=heading.textContent;
  const seen=()=>{const {left,right}=box();return right>left && left>=0 && right<=document.documentElement.clientWidth+1;};
  // The emulator never shows this tab, and then nothing in it has a size.
  const shown=innerWidth>0;
  if(shown) await until('no-menu',seen).catch(()=>{const {left,right}=box();throw Error(['menu-at',left,right,'of',document.documentElement.clientWidth,innerWidth,document.visibilityState].join('-'));});
  for(const code of ['ka','en']) {
    menu.value=code;menu.dispatchEvent(new Event('change',{bubbles:true}));
    await until('not-shown-'+code,()=>document.documentElement.lang===code && menu.value===code && (heading.textContent===english)===(code==='en'));
    await until('not-saved-'+code,async()=>(await browser.storage.local.get('language')).language===code);
    if(shown && document.documentElement.scrollWidth>document.documentElement.clientWidth+1) return 'too-wide-'+code;
  }
  return shown?'ok':'ok-without-size';
})().catch(e=>String(e.message).replace(/[^\\w-]+/g,'-'))'''


def wait(predicate, seconds, what):
    end = time.time() + seconds
    while time.time() < end:
        if predicate():
            return
        time.sleep(0.5)
    raise AssertionError(f'Timed out waiting for {what}. Requests seen: {hits}')


def test_copy(source, target):
    """The release ZIP plus a settings-page check that sets the test rules."""
    with zipfile.ZipFile(source) as src, zipfile.ZipFile(target, 'w') as out:
        for name in src.namelist():
            data = src.read(name)
            if name == 'manifest.json':
                manifest = json.loads(data)
                manifest['background']['scripts'].append('open-settings.js')
                data = json.dumps(manifest).encode()
            if name == 'settings.html':
                data = data.replace(b'</body>', b'<script src="android-check.js"></script></body>')
            out.writestr(name, data)
        out.writestr('open-settings.js',
                     'browser.runtime.onInstalled.addListener(() => browser.runtime.openOptionsPage());'
                     # Without the page a new install opens: Settings is what this looks at.
                     'browser.tabs.create = (create => o => o.url?.endsWith("/setup.html") ? Promise.resolve({}) : create(o))(browser.tabs.create);')
        rules = '\n'.join(['/fari-tp-check.js$script,third-party', '/fari-block-check.js$script'])
        out.writestr('android-check.js', f'''
(async()=>{{
  const info=await browser.runtime.getPlatformInfo();
  const r=await browser.runtime.sendMessage({{action:'rules',custom:{json.dumps(rules)}}});
  const ok=!r.error && r.stats && r.stats.Personal && r.stats.Personal.network===2;
  await fetch('http://{PAGE_HOST}/rules-'+(ok?'set':'failed')+'-'+info.os);
  // In front, so that the page has a size.
  await browser.tabs.update((await browser.tabs.getCurrent()).id,{{active:true}}).catch(()=>{{}});
  await fetch('http://{PAGE_HOST}/language-'+await {LANGUAGE});
}})().catch(e=>fetch('http://{PAGE_HOST}/rules-error'));''')


def geckodriver():
    """geckodriver from PATH, the runner image, or Selenium Manager."""
    found = shutil.which('geckodriver')
    if not found and os.environ.get('GECKOWEBDRIVER'):
        candidate = Path(os.environ['GECKOWEBDRIVER']) / 'geckodriver'
        found = str(candidate) if candidate.exists() else None
    if not found:
        from selenium.webdriver.common.selenium_manager import SeleniumManager
        found = SeleniumManager().binary_paths(['--driver', 'geckodriver'])['driver_path']
    return found


def start_driver(options):
    """Selenium's own launcher adds a desktop Firefox binary, which geckodriver
    refuses next to androidPackage, so start geckodriver here and connect."""
    with socket.socket() as s:
        s.bind(('127.0.0.1', 0))
        port = s.getsockname()[1]
    process = subprocess.Popen([geckodriver(), '--port', str(port)], stdout=sys.stdout, stderr=sys.stderr)
    end = time.time() + 30
    while time.time() < end:
        try:
            socket.create_connection(('127.0.0.1', port), timeout=1).close()
            break
        except OSError:
            time.sleep(0.3)
    driver = webdriver.Remote(command_executor=f'http://127.0.0.1:{port}', options=options)
    driver.command_executor.add_command('INSTALL_ADDON', 'POST', '/session/$sessionId/moz/addon/install')
    return driver, process


def adb(*args):
    return subprocess.run(['adb', *args], check=False, capture_output=True, text=True).stdout


def main():
    root = Path(__file__).resolve().parent.parent
    subprocess.run([sys.executable, 'build.py'], cwd=root, check=True, stdout=subprocess.DEVNULL)
    server = ThreadingHTTPServer(('0.0.0.0', PORT), Handler)
    Thread(target=server.serve_forever, daemon=True).start()
    print('Firefox for Android:', adb('shell', 'dumpsys', 'package', PACKAGE).split('versionName=')[1].split()[0])
    options = Options()
    options.enable_mobile(android_package=PACKAGE)
    with tempfile.TemporaryDirectory() as td:
        xpi = Path(td) / 'android-check.xpi'
        test_copy(root / 'dist' / 'FariGuard-firefox.zip', xpi)
        driver, process = start_driver(options)
        try:
            driver.execute('INSTALL_ADDON', {'addon': base64.b64encode(xpi.read_bytes()).decode(), 'temporary': True})
            wait(lambda: any(h.startswith('/rules-') for h in hits), 90, 'the extension to start and set rules')
            result = next(h for h in hits if h.startswith('/rules-'))
            assert result == '/rules-set-android', f'Rules not set: {result}'
            print('Fari Guard started on Android and loaded the test rules.')
            wait(lambda: any(h.startswith('/language-') for h in hits), 60, 'the language menu')
            language = next(h for h in hits if h.startswith('/language-'))
            driver.get(f'http://{PAGE_HOST}/page.html')
            wait(lambda: '/page-done' in hits, 60, 'the test page')
            time.sleep(1)
            requested = set(hits)
            checks = {
                'same-host request is not third party, loads': '/first/fari-tp-check.js' in requested,
                'other-host request is third party, blocked': '/third/fari-tp-check.js' not in requested,
                'list rule blocks a script': '/plain/fari-block-check.js' not in requested,
                'an ordinary script loads': '/plain/fari-allowed.js' in requested,
                f'the language menu changes Settings and saves the choice ({language[10:]})': language.startswith('/language-ok'),
            }
            for name, ok in checks.items():
                print(('PASS ' if ok else 'FAIL ') + name)
            if not all(checks.values()):
                raise SystemExit(f'Android check failed. Requests: {sorted(requested)}')
            print('All Android checks passed.')
        finally:
            try:
                driver.quit()
            finally:
                server.shutdown()
                process.terminate()


if __name__ == '__main__':
    main()
