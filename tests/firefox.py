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
            data = b'''<!doctype html><div class="ad-banner">ad</div><div id="news" class="should-stay">news</div>
            <div class="sponsor-box">sponsor</div>
            <div class="promo" style="color: red;">promo</div>
            <div class="promo" id="legitimate">article</div>
            <aside id="slot"><span class="paid">paid</span></aside>
            <div class="keep">kept</div>
            <script src="/pagead/fixture.js"></script><script src="/normal.js"></script>
            <script src="/fixture-tracker.js"></script>
            <script src="/campaign-71.js"></script><script src="/campaign-news.js"></script>'''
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
        assert '/fixture-tracker.js' in hits and '/campaign-71.js' in hits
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
                if name == 'settings.html':
                    data = data.replace(b'</body>',b'<script src="check-settings.js"></script></body>')
                out.writestr(name,data)
            out.writestr('open-settings.js',
                         'browser.runtime.onInstalled.addListener(() => browser.runtime.openOptionsPage());')
            # Firefox isolates extension documents from WebDriver. A packaged test
            # fixture in this disposable copy exercises the extension's own UI.
            out.writestr('check-settings.js', 'const callbackURL='+json.dumps(url)+';\n'+r'''
(async()=>{
  const until=async check=>{
    for(let i=0;i<200;i++) {
      if(check()) return;
      await new Promise(resolve=>setTimeout(resolve,40));
    }
    throw Error('Settings did not reach the expected state');
  };
  const id=k=>document.getElementById(k);
  await until(()=>document.querySelectorAll('#sources .row').length===4);
  id('advanced').open=true;
  id('customRules').value=[
    '!#if env_firefox && !env_mobile', '/campaign-[0-9]+\\.js$/$script',
    '!#else', '/campaign-news.js$script', '!#endif',
    '/fixture-tracker.js$script,important', '@@/fixture-tracker.js',
    '/normal.js$script', '/normal.js$script,badfilter',
    '127.0.0.1##.sponsor-box', '127.0.0.1#@#.ad-banner',
    '##.should-stay', '@@||127.0.0.1^$generichide',
    '127.0.0.1#$#.promo[style*="color: red;"] { display:none !important; }',
    '127.0.0.1#?#aside:has(> .paid)',
    '127.0.0.1#$#.keep { display:none !important; }',
    '127.0.0.1#@$#.keep { display:none !important; }',
    '127.0.0.1#$##legitimate { color:red; display:none !important; }'
  ].join('\n');
  id('saveRules').click();
  await until(()=>id('report').textContent.includes('11 active') && id('report').textContent.includes('2 skipped'));
  await fetch(callbackURL+'settings-passed');
})().catch(()=>fetch(callbackURL+'settings-failed'));
''')
        original = driver.current_window_handle
        driver.install_addon(str(test_copy), temporary=True)
        wait = WebDriverWait(driver, 20)
        wait.until(lambda _: '/settings-passed' in hits or '/settings-failed' in hits)
        assert '/settings-passed' in hits, hits
        driver.switch_to.window(original)
        hits.clear()
        driver.get(url)
        wait.until(lambda d: not d.find_element('css selector','.sponsor-box').is_displayed())
        assert driver.find_element('css selector','.ad-banner').is_displayed()
        assert driver.find_element('id','news').is_displayed()
        assert not driver.find_element('css selector','.promo[style]').is_displayed()
        assert not driver.find_element('id','slot').is_displayed()
        assert driver.find_element('id','legitimate').is_displayed()
        assert driver.find_element('css selector','.keep').is_displayed()
        assert '/campaign-71.js' not in hits and '/campaign-news.js' in hits
        assert '/fixture-tracker.js' not in hits and '/normal.js' in hits, hits
        print('Firefox passed settings, custom network rules and cosmetic exception checks')
    server.shutdown()
