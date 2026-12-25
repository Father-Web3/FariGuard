"""Exercise a temporary installation on an isolated loopback page."""
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from urllib.parse import quote, unquote
import base64
import json
import os
import select
import socket
import socketserver
import ssl
import subprocess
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
        if self.path.startswith('/navigation-'):
            mime = 'text/html'
            data = b'<!doctype html><article id="reached">Navigation reached the fixture</article>'
        elif self.path == '/feed':
            # A long page that keeps loading.
            mime = 'text/html'
            data = b'''<!doctype html><main id="feed"></main><script>
            const feed=document.getElementById('feed');
            window.add=(from,count)=>{const all=document.createDocumentFragment();for(let i=from;i<from+count;i++) {
              const card=document.createElement('div');card.className='feed-card';card.id='c'+i;
              card.innerHTML='<b>Story '+i+'</b><span>'+(i%10===3?'Sponsored':'New')+'</span>';all.append(card);}feed.append(all);};
            window.hidden=()=>[...document.querySelectorAll('.feed-card')].filter(c=>!c.offsetHeight).map(c=>+c.id.slice(1)).join();
            const card=n=>document.getElementById('c'+n), say=(c,text)=>{c.lastChild.textContent=text;}, away=[];
            window.shuffle=()=>{say(card(3),'New');say(card(5),'Sponsored');away.push(card(13));card(13).remove();card(23).remove();};
            window.back=()=>{say(away[0],'New');feed.append(away[0]);};
            add(0,30);</script>'''
        elif self.path == '/':
            mime = 'text/html'
            data = b'''<!doctype html><div class="ad-banner" style="display:block!important">ad</div><div id="news" class="should-stay">news</div>
            <div class="sponsor-box">sponsor</div>
            <div id="layout" class="noscroll" style="margin-top:45px;display:none">test</div>
            <div class="discard">ad</div><article id="labeled"><h3>Sponsored</h3></article>
            <article class="offer" id="promoted"><header><span>Sponsored</span></header></article>
            <article class="offer" id="editorial"><header><span>News</span></header>Sponsored</article>
            <div class="promo" style="color: red;">promo</div>
            <div class="promo" id="legitimate">article</div>
            <aside id="slot"><span class="paid">paid</span></aside>
            <div class="keep">kept</div>
            <div id="spacer" class="gap" style="margin-top:32px">article</div>
            <div id="saved" class="gap keep-gap" style="margin-top:32px">heading</div>
            <div id="utility" class="md:sponsored">ad</div>
            <span class="sponsor-label" id="label">&#4320;&#4308;&#4313;&#4314;&#4304;&#4315;&#4304;</span>
            <span class="sponsor-label" id="headline">Headline</span>
            <a id="story" href="/article" ping="/audit">Read article</a>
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


class Lists(BaseHTTPRequestHandler):
    """Filter lists over HTTPS, one of them behind a redirect to plain http."""
    def do_GET(self):
        hits.append('secure:' + self.path)
        if self.path == '/hop.txt':
            self.send_response(302)
            self.send_header('Location', plain + 'over-plain-http.txt')
            self.end_headers()
            return
        self.send_response(200)
        self.send_header('Content-Type', 'text/plain')
        self.end_headers()
        self.wfile.write(b'! Title: Fixture list\n||linked-fixture.test^\n127.0.0.1##.linked-box\n')


class Tunnel(socketserver.BaseRequestHandler):
    """HTTPS CONNECT to lists.test, forwarded to the local list server."""
    def handle(self):
        data = b''
        while b'\r\n\r\n' not in data:
            chunk = self.request.recv(4096)
            if not chunk:
                return
            data += chunk
        line = data.split(b'\r\n', 1)[0].decode('ascii', 'replace')
        target = line.split()[1] if line.startswith('CONNECT ') else ''
        host, _, port = target.rpartition(':')
        if host != 'lists.test' or port != str(self.server.lists_port):
            self.request.sendall(b'HTTP/1.1 403 Forbidden\r\n\r\n')
            return
        upstream = socket.create_connection(('127.0.0.1', self.server.lists_port), timeout=10)
        try:
            self.request.sendall(b'HTTP/1.1 200 Connection Established\r\n\r\n')
            leftover = data.split(b'\r\n\r\n', 1)[1]
            if leftover:
                upstream.sendall(leftover)
            sockets = [self.request, upstream]
            while True:
                readable, _, failed = select.select(sockets, [], sockets, 30)
                if failed or not readable:
                    return
                for sock in readable:
                    other = upstream if sock is self.request else self.request
                    buf = sock.recv(65536)
                    if not buf:
                        return
                    other.sendall(buf)
        finally:
            upstream.close()


addon_id = '{cf7140b7-59ab-4586-b3d5-f633bf9f31cb}'
options = Options()
options.add_argument('-headless')
options.accept_insecure_certs = True
if os.getenv('FARI_FIREFOX'):
    options.binary_location = os.environ['FARI_FIREFOX']
with ThreadingHTTPServer(('127.0.0.1', 0), Fixture) as server, ThreadingHTTPServer(('127.0.0.1', 0), Lists) as lists, \
        socketserver.ThreadingTCPServer(('127.0.0.1', 0), Tunnel) as proxy, \
        tempfile.TemporaryDirectory() as td:
    Thread(target=server.serve_forever, daemon=True).start()
    url = plain = 'http://127.0.0.1:%d/' % server.server_port
    key, cert = Path(td) / 'key.pem', Path(td) / 'cert.pem'
    subprocess.run(['openssl', 'req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', str(key), '-out', str(cert),
                    '-days', '2', '-subj', '/CN=lists.test', '-addext', 'subjectAltName=DNS:lists.test,IP:127.0.0.1'], check=True, capture_output=True)
    tls = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    tls.minimum_version = ssl.TLSVersion.TLSv1_2
    tls.load_cert_chain(cert, key)
    lists.socket = tls.wrap_socket(lists.socket, server_side=True)
    Thread(target=lists.serve_forever, daemon=True).start()
    proxy.daemon_threads = True
    proxy.lists_port = lists.server_port
    Thread(target=proxy.serve_forever, daemon=True).start()
    # List links reject loopback, so the fixture is reached as lists.test.
    pac = 'function FindProxyForURL(url, host){return host==="lists.test"?"PROXY 127.0.0.1:%d":"DIRECT";}' % proxy.server_address[1]
    options.set_preference('network.proxy.type', 2)
    options.set_preference('network.proxy.autoconfig_url', 'data:text/plain,' + quote(pac))
    secure = 'https://lists.test:%d/' % lists.server_port
    with webdriver.Firefox(options=options) as driver:
        driver.get(url)
        assert '/pagead/fixture.js' in hits and '/normal.js' in hits, hits
        assert driver.find_element('css selector','.ad-banner').is_displayed()
        hits.clear()
        xpi = shutil.copyfile('dist/FariGuard-firefox.zip', Path(td)/'test.xpi')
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
                    manifest['background']['scripts'] += ['shared-cases.js', 'open-settings.js']
                    data = json.dumps(manifest)
                if name == 'settings.html':
                    data = data.replace(b'</body>',b'<script src="check-settings.js" defer></script></body>')
                if name == 'malware.txt':
                    # A stand-in malware list naming one test host.
                    data = ('# Title: Online Malicious Domains Blocklist\n# Updated: 2099-01-01T00:00:00Z\n'
                            '# Source: https://urlhaus.abuse.ch/api/\nmalware-fixture.test\n' +
                            ''.join('filler-%d.test\n' % i for i in range(120))).encode()
                out.writestr(name,data)
            out.writestr('open-settings.js',
                         'browser.runtime.onInstalled.addListener(() => browser.runtime.openOptionsPage());')
            # The cases both builds must decide the same way, in this Firefox.
            out.writestr('shared-cases.js', Path('tests/shared/firefox.js').read_text() +
                         'sharedCases(' + Path('tests/shared/decisions.json').read_text() + ')'
                         '.then(r=>r.wrong.length?r.wrong.join("\\n"):r.count+" cases",e=>"failed: "+e.message)'
                         '.then(t=>fetch(' + json.dumps(url) + '+"shared-"+encodeURIComponent(t)));')
            # Firefox isolates extension documents from WebDriver. A packaged test
            # fixture in this disposable copy exercises the extension's own UI.
            out.writestr('check-settings.js', 'const callbackURL='+json.dumps(url)+',listURL='+json.dumps(secure)+';\n'+r'''
(async()=>{
  const until=async check=>{
    for(let i=0;i<200;i++) {
      if(check()) return;
      await new Promise(resolve=>setTimeout(resolve,40));
    }
    throw Error('Settings did not reach the expected state');
  };
  const id=k=>document.getElementById(k);
  // Every catalog list, Fari List included, grouped. A section is drawn when it
  // is open.
  location.hash='#lists';
  await until(()=>document.querySelectorAll('#sources [data-list]').length>=26 &&
    document.querySelectorAll('#sources .group').length===6);
  const logo=document.querySelector('header img'), toolbar=new Image();
  toolbar.src=browser.runtime.getURL('toolbar.svg');
  await Promise.all([logo.decode(),toolbar.decode()]);
  if(logo.naturalWidth!==128 || toolbar.naturalWidth!==16) throw Error('Unexpected logo dimensions');
  if(id('documents').checked) throw Error('Document blocking must be opt-in');
  const saved=async()=>(await browser.runtime.sendMessage({action:'info'})).config;
  await until(()=>!id('documents').disabled);
  // A switch saves itself.
  id('documents').click();
  await until(()=>id('status').textContent.includes('Saved'));
  if(!(await saved()).documents) throw Error('The switch was not saved');
  // Another tab turns updates off while this one has an unsaved domain edit.
  // Saving the domains must not turn them back on.
  id('block').value='unsaved-edit.test';
  await browser.runtime.sendMessage({action:'flag',key:'auto',value:false});
  id('save').click();
  await until(()=>id('status').textContent.includes('Settings saved'));
  const now=await saved();
  if(now.auto || !now.documents || now.block.join()!=='unsaved-edit.test') throw Error('Saving domains changed something else');
  id('customRules').value=[
    '!#if env_firefox && !env_mobile', '/campaign-[0-9]+\\.js$/$script',
    '!#else', '/campaign-news.js$script', '!#endif',
    '/fixture-tracker.js$script,important', '@@/fixture-tracker.js',
    '/normal.js$script', '/normal.js$script,badfilter',
    '127.0.0.1##.sponsor-label:has-text(რეკლამა)',
    '127.0.0.1#%#//scriptlet("remove-attr", "ping", "a[ping]")',
    '127.0.0.1#$##layout { margin-top:10px !important; display:block !important; }',
    '127.0.0.1#$?#.discard { remove: true; }',
    '127.0.0.1#?#h3:contains(/^Sponsored$/):upward(1)',
    '127.0.0.1#%#//scriptlet("remove-class", "noscroll", "#layout")',
    '/noop-test.js$script,redirect=noopjs',
    '127.0.0.1##.sponsor-box', '127.0.0.1#@#.ad-banner', '127.0.0.1##.feed-card:has-text(Sponsored)',
    '##.should-stay', '@@||127.0.0.1^$generichide',
    '127.0.0.1#$#.promo[style*="color: red;"] { display:none !important; }',
    '127.0.0.1#?#aside:has(> .paid)',
    'paper.*##.banner',
    '/navigation-$document','@@/navigation-allowed$document',
    '127.0.0.1#?#article.offer:has(> header > span:contains(Sponsored))',
    '127.0.0.1##.md\\:sponsored',
    '127.0.0.1#$##spacer { margin-top: 0px !important; }',
    '127.0.0.1#$##saved { margin-top: 0 !important; }',
    '127.0.0.1#@$##saved { margin-top: 0px !important; }',
    '127.0.0.1#$#.keep { display:none !important; }',
    '127.0.0.1#@$#.keep { display:none !important; }',
    '127.0.0.1#$##legitimate { color:red; display:none !important; }'
  ].join('\n');
  location.hash='#filters';
  id('saveRules').click();
  await until(()=>id('report').textContent.includes('27 active') && id('report').textContent.includes('2 skipped'));
  // Fix this site, for a page in another tab: the filter behind each block.
  const page=await browser.tabs.create({url:callbackURL,active:false});
  let rows=[];
  for(let i=0;i<100 && rows[0]?.by.length!==3;i++) {
    await new Promise(resolve=>setTimeout(resolve,100));
    rows=(await browser.runtime.sendMessage({action:'read',id:page.id,site:'127.0.0.1'})).rows||[];
  }
  const by=rows.find(r=>r.key==='127.0.0.1|script')?.by.map(b=>b.list+' '+b.filter).sort().join();
  if(by!=='Fari Guard’s ad addresses ,My filters /campaign-[0-9]+\\.js$/$script,My filters /fixture-tracker.js$script,important') throw Error('Fix this site shows '+by);
  await browser.tabs.remove(page.id);
  // A list added by link in Settings, and one that would leave HTTPS.
  location.hash='#lists';
  id('linkUrl').value=listURL+'list.txt';id('addLink').click();
  await until(()=>document.querySelector('[data-list=Link1]')?.textContent.includes('Fixture list'));
  const added=await browser.runtime.sendMessage({action:'filters'});
  if(added.links.length!==1 || added.stats.Link1.network!==1 || added.stats.Link1.cosmetic!==1) throw Error('The linked list was not used');
  const hop=await browser.runtime.sendMessage({action:'addLink',url:listURL+'hop.txt'});
  if(!hop.error) throw Error('A list was taken over plain http');
  // Every language, at once and without a reload. Then English again.
  for(const code of [...Object.keys(Lang.names).slice(1),'en']) {
    id('language').value=code;id('language').dispatchEvent(new Event('change'));
    await until(()=>Lang.code===code && document.documentElement.lang===code);
    const words=code==='en'?{}:await (await fetch('language-'+code+'.json')).json(), say=text=>words[text]||text;
    // The texts in the page change first, and the rows once the choice is saved.
    await until(()=>id('t-lists').textContent===say('Filter lists') && id('save').textContent===say('Save settings') &&
      document.querySelector('[data-list=Georgian] .tag')?.textContent===say('Built in') &&
      document.querySelector('[data-list=Turkish] b').textContent.startsWith(say('Turkish')))
      .catch(()=>{throw Error('Not translated to '+code);});
    if(code==='ka' && Lang.date(Date.UTC(2026,11,22,12))!=='22.12.2026') throw Error('Georgian dates look like '+Lang.date(Date.UTC(2026,11,22,12)));
  }
  if((await browser.storage.local.get('language')).language!=='en') throw Error('The language was not saved');
  await until(()=>id('language').value==='en');
  // A scam site named by Fari List never opens: the warning page does.
  const scam=await browser.tabs.create({url:'http://fari-guard-check.adjarabet.top/',active:false});
  let shown='';
  for(let i=0;i<100 && !shown.includes('blocked.html');i++) {
    await new Promise(resolve=>setTimeout(resolve,100));shown=(await browser.tabs.get(scam.id)).url;
  }
  if(!shown.startsWith(browser.runtime.getURL('blocked.html')+'#')) throw Error('A scam site opened '+shown);
  await browser.tabs.remove(scam.id);
  // Report cancellation from Firefox itself. Waiting for a blocked page
  // to load can otherwise stall WebDriver until its page-load timeout.
  browser.webRequest.onErrorOccurred.addListener(d=>{
    if(d.type==='main_frame' && d.url===callbackURL+'navigation-denied') {
      fetch(callbackURL+'observed-cancellation');
    }
  },{urls:['http://127.0.0.1/*']});
  await fetch(callbackURL+'settings-passed');
})().catch(e=>fetch(callbackURL+'why-'+encodeURIComponent(e.message)).then(()=>fetch(callbackURL+'settings-failed')));
''')
        original = driver.current_window_handle
        driver.install_addon(str(test_copy), temporary=True)
        wait = WebDriverWait(driver, 20)
        wait.until(lambda _: '/settings-passed' in hits or '/settings-failed' in hits)
        assert '/settings-passed' in hits, hits
        assert 'secure:/hop.txt' in hits and '/over-plain-http.txt' not in hits, hits
        print('Firefox passed adding a list by link, and never followed it to plain http')
        print('Firefox passed naming the filter behind each block')
        print('Firefox passed every language in Settings, and the warning page for a scam site named by Fari List')
        wait.until(lambda _: any(h.startswith('/shared-') for h in hits))
        shared = unquote(next(h for h in hits if h.startswith('/shared-'))[len('/shared-'):])
        assert shared.endswith(' cases'), shared
        print('Firefox passed', shared, 'shared with the Chromium build')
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
        assert not driver.find_element('id','utility').is_displayed()
        assert driver.find_element('id','spacer').value_of_css_property('margin-top') == '0px'
        assert driver.find_element('id','saved').value_of_css_property('margin-top') == '32px'
        print('Firefox passed logo decoding, utility classes and scoped spacing exceptions')
        layout = driver.find_element('id','layout')
        wait.until(lambda _: layout.is_displayed() and not layout.get_attribute('class'))
        assert layout.value_of_css_property('margin-top') == '10px'
        wait.until(lambda d: not d.find_elements('css selector','.discard'))
        wait.until(lambda d: not d.find_element('id','labeled').is_displayed())
        assert driver.execute_async_script("""
          const done=arguments[0], script=document.createElement('script');
          script.onload=()=>done(true);
          script.onerror=()=>done(false);
          script.src='/noop-test.js';
          document.head.append(script);
        """)
        assert '/noop-test.js' not in hits, hits
        print('Firefox passed local script substitution, removal, class cleanup and label traversal')
        promoted = driver.find_element('id','promoted')
        wait.until(lambda _: not promoted.is_displayed())
        assert driver.find_element('id','editorial').is_displayed()
        driver.execute_script("arguments[0].querySelector('span').textContent='News'", promoted)
        wait.until(lambda _: promoted.is_displayed())
        label = driver.find_element('id','label')
        wait.until(lambda _: not label.is_displayed())
        assert driver.find_element('id','headline').is_displayed()
        link = driver.find_element('id','story')
        assert link.get_dom_attribute('ping') is None and link.get_dom_attribute('href') == '/article'
        driver.execute_script("arguments[0].textContent='Updated story'", label)
        wait.until(lambda _: label.is_displayed())
        driver.execute_script("arguments[0].textContent='რეკლამა'", label)
        wait.until(lambda _: not label.is_displayed())
        print('Firefox passed Georgian text changes and scoped ping removal')
        assert '/campaign-71.js' not in hits and '/campaign-news.js' in hits
        assert '/fixture-tracker.js' not in hits and '/normal.js' in hits, hits
        print('Firefox passed settings, custom network rules and cosmetic exception checks')
        # New items, changed items and items that come back, on a growing page.
        driver.get(url+'feed')
        shows = lambda *cards: wait.until(lambda d: d.execute_script('return hidden()') == ','.join(map(str, cards)))
        shows(3, 13, 23)
        driver.execute_script('add(30,60)')
        shows(3, 13, 23, 33, 43, 53, 63, 73, 83)
        driver.execute_script('shuffle()')
        shows(5, 33, 43, 53, 63, 73, 83)
        driver.execute_script('back();add(90,30)')
        shows(5, 33, 43, 53, 63, 73, 83, 93, 103, 113)
        print('Firefox passed text filters on a page that keeps loading')
        driver.get(url+'navigation-allowed')
        assert driver.find_element('id','reached').is_displayed()
        driver.execute_script("setTimeout(()=>location.assign('/navigation-denied'), 50)")
        wait.until(lambda _: '/observed-cancellation' in hits or '/navigation-denied' in hits)
        assert '/observed-cancellation' in hits, hits
        assert '/navigation-allowed' in hits and '/navigation-denied' not in hits, hits
        driver.set_page_load_timeout(15)
        driver.get(url+'navigation-allowed-again')
        assert driver.find_element('id','reached').is_displayed()
        print('Firefox passed document blocking, exceptions and dynamic sponsored card checks')
        # A visit to a listed malware host lands on the extension's warning page
        # before any connection is made.
        driver.get('http://malware-fixture.test:%d/download.exe' % server.server_port)
        WebDriverWait(driver,10).until(lambda d: d.current_url.startswith('moz-extension://'))
        assert '/blocked.html#' in driver.current_url, driver.current_url
        assert 'malware-fixture.test' in driver.current_url, driver.current_url
        assert '/download.exe' not in hits, hits
        print('Firefox passed the malware warning page check')
    # Private browsing: every window in this profile is private. The unmodified
    # release must block requests and hide elements there too.
    private = Options()
    if os.getenv('FARI_FIREFOX'):
        private.binary_location = os.environ['FARI_FIREFOX']
    private.add_argument('-headless')
    private.set_preference('browser.privatebrowsing.autostart', True)
    with webdriver.Firefox(options=private) as driver:
        hits.clear()
        driver.get(url)
        assert '/pagead/fixture.js' in hits, hits
        # Firefox only runs an extension in private windows once that is allowed,
        # as a person does in about:addons. GeckoDriver can grant it at install.
        payload = {'addon': base64.b64encode(Path(xpi).read_bytes()).decode(), 'temporary': True,
                   'allowPrivateBrowsing': True}
        driver.execute('INSTALL_ADDON', payload)
        hits.clear()
        driver.refresh()
        WebDriverWait(driver,10).until(lambda d: not d.find_element('css selector','.ad-banner').is_displayed())
        assert driver.find_element('id','news').is_displayed()
        assert '/normal.js' in hits and '/pagead/fixture.js' not in hits, hits
        print('Firefox passed network and element hiding checks in a private window')
    server.shutdown()
