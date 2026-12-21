"""Fari Guard for Chromium in a real Chrome.

Loads chromium/dist/unpacked in a fresh profile and checks, on local pages
served for made-up hostnames, that:

- the packaged rule sets are on and Chrome accepted them,
- ads, trackers and malware hosts are blocked, and ordinary content loads,
- element hiding, the blocked count and Fix this site rows work,
- a Fix this site trial lets one service through, and Undo blocks it again,
- Off on a site lets everything through,
- a known malware site opens the warning page, and Continue anyway works,
- a blocked tag script is replaced by the local stand-in,
- a filter list added by link blocks, and removing it unblocks,
- My filters block, and their $badfilter and @@ exceptions win,
- link cleaning removes tracking parameters and keeps signed links,
- the warning page can't be framed, probed by pages or used to unblock other sites,
- a trial ends when the tab leaves the web,
- pop-ups from $all filters close after the worker wakes,
- every regular expression in the rules compiles in Chrome.

Run node chromium/build.js first. Needs Playwright for Python and a
Chromium that still loads unpacked extensions from the command line: Chrome
for Testing or Playwright's Chromium (branded Chrome 137+ ignores the flag).
Set FARI_CHROME to its path, or leave it unset for Playwright's Chromium.
Binds ports 80 and 443 on 127.0.0.1, so it runs as root in CI containers.
"""
import functools
import json
import os
import re
import ssl
import subprocess
import sys
import tempfile
import threading
import time
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
EXT = ROOT / 'dist' / 'unpacked'
failures = []


def check(ok, label):
    print(('PASS ' if ok else 'FAIL ') + label, flush=True)
    if not ok:
        failures.append(label)


def site(tmp):
    """Local pages. Every hostname resolves to 127.0.0.1."""
    www = tmp / 'www'
    (www / 'tag' / 'js').mkdir(parents=True)
    (www / 'ok.js').write_text('window.okLoaded=1;')
    (www / 'tag' / 'js' / 'gpt.js').write_text('window.adLoaded=1;')
    (www / 'analytics.js').write_text('window.trackerLoaded=1;')
    (www / 'gtm.js').write_text('window.realTagManager=1;')
    (www / 'mine.js').write_text('window.mineLoaded=1;')
    (www / 'linked.js').write_text('window.linkedLoaded=1;')
    (www / 'index.html').write_text('''<!doctype html><title>News</title>
<div class="ad-banner" id="banner">Ad</div><p id="text">Story</p>
<script src="https://cdn.legit-site.test/ok.js"></script>
<script src="https://securepubads.g.doubleclick.net/tag/js/gpt.js"></script>
<script src="https://www.google-analytics.com/analytics.js"></script>
<script src="https://cdn.mine-filter.test/mine.js"></script>
<script src="https://cdn.linked-list.test/linked.js"></script>
<script src="https://cdn.fresh-easylist.test/fresh.js"></script>
<script src="https://www.mykadri.tv/preroll/ad.js"></script>
<script src="https://mykadri.unrelated.test/preroll/unrelated.js"></script>
<script src="https://star-entity.test/custompath/foo.js"></script>
<a id="pop" href="https://allpopup.test/" target="_blank">open</a>''')
    (www / 'preroll').mkdir()
    (www / 'preroll' / 'ad.js').write_text('window.prerollLoaded=1;')
    (www / 'preroll' / 'unrelated.js').write_text('window.unrelatedPrerollLoaded=1;')
    (www / 'custompath').mkdir()
    (www / 'custompath' / 'foo.js').write_text('window.starEntityLoaded=1;')
    (www / 'tag.html').write_text('''<!doctype html><title>Tags</title>
<script src="https://www.googletagmanager.com/gtm.js?id=GTM-TEST&l=myLayer"></script>''')
    (www / 'list.txt').write_text('[Adblock Plus 2.0]\n! Title: Test linked list\n||linked-list.test^\n')
    (www / 'hosts.txt').write_text('# Title: Test hosts\n0.0.0.0 hosts-a.test\n0.0.0.0 hosts-b.test\n')
    (www / 'page.html').write_text('<!doctype html><title>not a list</title><p>hello</p>')
    (www / 'easylist').mkdir()
    # The packaged EasyList with a later version and one more rule.
    packaged = (ROOT / 'src' / 'easylist.txt').read_text()
    newer = re.sub(r'^! Version: \d{12}', '! Version: 209912310000', packaged, count=1, flags=re.M)
    (www / 'easylist' / 'easylist.txt').write_text(newer + '\n||fresh-easylist.test^\n')
    (www / 'huge.txt').write_text('! Title: Too big\n' + '\n'.join(f'||big-list.test/path-{i}^' for i in range(30000)) + '\n')
    (www / 'fresh.js').write_text('window.freshLoaded=1;')
    key, cert = tmp / 'key.pem', tmp / 'cert.pem'
    subprocess.run(['openssl', 'req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', str(key), '-out', str(cert),
                    '-days', '2', '-subj', '/CN=fari.test'], check=True, capture_output=True)

    class Quiet(SimpleHTTPRequestHandler):
        def log_message(self, *args):
            pass

    class Server(ThreadingHTTPServer):
        def handle_error(self, request, client_address):
            pass  # a closed tab drops its connection; that's expected

    handler = functools.partial(Quiet, directory=str(www))
    servers = []
    for port in (80, 443):
        server = Server(('127.0.0.1', port), handler)
        if port == 443:
            context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
            context.minimum_version = ssl.TLSVersion.TLSv1_2
            context.load_cert_chain(cert, key)
            server.socket = context.wrap_socket(server.socket, server_side=True)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        servers.append(server)
    return servers


def sw_now(ctx):
    # A woken worker is a new Playwright object.
    for _ in range(50):
        if ctx.service_workers:
            return ctx.service_workers[-1]
        time.sleep(0.1)
    return ctx.wait_for_event('serviceworker', timeout=10000)


def main():
    if not (EXT / 'manifest.json').exists():
        sys.exit('Run node chromium/build.js first')
    tmp = Path(tempfile.mkdtemp())
    servers = site(tmp)
    with sync_playwright() as p:
        options = dict(headless=os.environ.get('FARI_HEADED') != '1', args=[
            f'--disable-extensions-except={EXT}', f'--load-extension={EXT}', '--no-proxy-server',
            '--host-resolver-rules=MAP * 127.0.0.1', '--ignore-certificate-errors', '--no-first-run'])
        if os.environ.get('FARI_CHROME'):
            options['executable_path'] = os.environ['FARI_CHROME']
        else:
            options['channel'] = 'chromium'
        ctx = p.chromium.launch_persistent_context(str(tmp / 'profile'), **options)
        sw = ctx.service_workers[0] if ctx.service_workers else ctx.wait_for_event('serviceworker', timeout=20000)
        ext_id = sw.url.split('/')[2]
        print('Chrome', ctx.browser.version if ctx.browser else '', 'extension', ext_id)
        settings = ctx.new_page()
        settings.goto(f'chrome-extension://{ext_id}/settings.html')

        def send(message):
            return settings.evaluate('m=>browser.runtime.sendMessage(m)', message)

        def wait_rules():
            # The worker has started and made its first rules (the malware
            # warning rule at least) once it reports rules in use.
            for _ in range(100):
                info = send({'action': 'info'})
                if info and info.get('rules', {}).get('used'):
                    return info
                time.sleep(0.2)
            return send({'action': 'info'})

        info = wait_rules()
        enabled = sw.evaluate('chrome.declarativeNetRequest.getEnabledRulesets()')
        check(sorted(enabled) == ['core', 'easylist', 'easyprivacy', 'georgian', 'hagezi', 'malware'], 'packaged rule sets on: ' + ', '.join(sorted(enabled)))
        dynamic = sw.evaluate('chrome.declarativeNetRequest.getDynamicRules()')
        check(any(r['action']['type'] == 'redirect' and 'blocked.html' in json.dumps(r) for r in dynamic), 'malware warning rule is in place')
        check(info.get('platform') == 'chromium', 'Settings knows it runs on Chromium')
        fetched = sw.evaluate("fetch('http://lists.test/list.txt',{cache:'no-store'}).then(r=>r.url,()=>'refused')")
        check(not fetched.startswith('http:'), 'Fari Guard’s own downloads never use plain http (' + fetched + ')')
        # Chrome refuses a whole update over one regular expression it can't compile.
        regexes = [(r['condition']['regexFilter'], bool(r['condition'].get('isUrlFilterCaseSensitive')),
                    bool(r.get('action', {}).get('redirect', {}).get('regexSubstitution')))
                   for f in sorted((EXT / 'rules').glob('*.json')) if f.name != 'stats.json'
                   for r in json.loads(f.read_text()) if 'regexFilter' in r['condition']]
        regexes += [(r['condition']['regexFilter'], bool(r['condition'].get('isUrlFilterCaseSensitive')),
                     bool(r.get('action', {}).get('redirect', {}).get('regexSubstitution')))
                    for r in dynamic if 'regexFilter' in r['condition']]
        bad = sw.evaluate('''async list => {const out=[];for (const [regex,c,cap] of list) {
          const r=await chrome.declarativeNetRequest.isRegexSupported({regex,isCaseSensitive:c,requireCapturing:cap});if(!r.isSupported) out.push(regex);} return out;}''', regexes)
        check(not bad, f'all {len(regexes)} regular expressions compile in Chrome' + (f': {bad[:3]}' if bad else ''))

        page = ctx.new_page()
        page.bring_to_front()

        def tab_id(url_prefix):
            tabs = sw.evaluate('u=>chrome.tabs.query({}).then(t=>t.filter(x=>(x.url||"").startsWith(u)).map(x=>x.id))', url_prefix)
            return tabs[0] if tabs else None

        def load(url):
            page.goto(url)
            page.wait_for_timeout(800)

        def wait_row(key, tab, site):
            # A row appears when Chrome reports the request, which can lag the page on a slow machine.
            for _ in range(40):
                if any(x['key'] == key for x in send({'action': 'read', 'id': tab, 'site': site}).get('rows', [])):
                    return True
                time.sleep(0.1)
            return False

        def loaded(name):
            return page.evaluate(f'window.{name}===1')

        sw.evaluate("self.__redirects=[];chrome.webRequest.onBeforeRedirect.addListener(d=>self.__redirects.push([d.type,d.url,d.redirectUrl]),{urls:['<all_urls>']})")
        load('https://news.test/')
        check(loaded('okLoaded'), 'ordinary script loads')
        check(not loaded('adLoaded'), 'ad script blocked (doubleclick)')
        check(not loaded('trackerLoaded'), 'tracker blocked (google-analytics)')
        check(not loaded('prerollLoaded'), 'a ||name.*/path filter blocks (Georgian preroll rule)')
        check(loaded('unrelatedPrerollLoaded'), 'a ||name.*/path filter does not match an unrelated parent domain')
        check(page.evaluate('getComputedStyle(document.getElementById("banner")).display') == 'none', 'ad container hidden')
        check(page.evaluate('getComputedStyle(document.getElementById("text")).display') != 'none', 'page text stays visible')
        tid = tab_id('https://news.test/')
        read = send({'action': 'read', 'id': tid, 'site': 'news.test'})
        rows = {r['key']: r for r in read.get('rows', [])}
        check(read.get('blocked', 0) >= 2, f"blocked count recorded ({read.get('blocked')})")
        check('securepubads.g.doubleclick.net|script' in rows, 'Fix this site lists the blocked ad script')
        if 'securepubads.g.doubleclick.net|script' not in rows:
            print('  rows:', list(rows), '\n  ids:', sw.evaluate("[chrome.runtime.id,chrome.runtime.dynamicId||null,chrome.runtime.getURL('stand-ins/')]"),
                  '\n  redirects seen:', sw.evaluate('self.__redirects'))
        badge = sw.evaluate('id=>chrome.action.getBadgeText({tabId:id})', tid)
        check(badge not in ('', None), f'toolbar count shows ({badge})')

        # Fix this site: try one service, then undo.
        page.bring_to_front()
        wait_row('securepubads.g.doubleclick.net|script', tid, 'news.test')
        r = send({'action': 'test', 'id': tid, 'site': 'news.test', 'key': 'securepubads.g.doubleclick.net|script', 'seconds': 300})
        check(r.get('ok') is True, 'trial starts')
        load('https://news.test/')
        check(loaded('adLoaded') and not loaded('trackerLoaded'), 'trial lets only that service through')
        page.bring_to_front()
        send({'action': 'undo', 'id': tid, 'site': 'news.test'})
        load('https://news.test/')
        check(not loaded('adLoaded'), 'Undo blocks it again')
        page.bring_to_front()
        wait_row('securepubads.g.doubleclick.net|script', tid, 'news.test')
        r = send({'action': 'test', 'id': tid, 'site': 'news.test', 'key': 'securepubads.g.doubleclick.net|script', 'seconds': 0})
        trial_rules = [x for x in sw.evaluate('chrome.declarativeNetRequest.getSessionRules()') if x['priority'] == 9000]
        check(len(trial_rules) == 1, 'a tab trial adds one tab rule')
        if len(trial_rules) != 1:
            print('  test reply:', r, '\n  session rules:', sw.evaluate('chrome.declarativeNetRequest.getSessionRules()'),
                  '\n  rows:', [x['key'] for x in send({'action': 'read', 'id': tid, 'site': 'news.test'}).get('rows', [])])
        page.goto('about:blank')
        page.wait_for_timeout(500)
        check(not [r for r in sw.evaluate('chrome.declarativeNetRequest.getSessionRules()') if r['priority'] == 9000],
              'leaving the web ends the trial and removes its rule')
        load('https://news.test/')

        # Off on this site.
        page.bring_to_front()
        r = send({'action': 'profile', 'id': tid, 'site': 'news.test', 'mode': 'off', 'types': [], 'clean': False, 'family': False})
        check(r.get('ok') is True, 'profile Off saved ' + str(r.get('error', '')))
        sw.evaluate('self.__redirects=[]')
        load('https://news.test/')
        off_ok = loaded('adLoaded') and loaded('trackerLoaded')
        check(off_ok, 'Off lets everything through')
        if not off_ok:
            print('  ad', loaded('adLoaded'), 'tracker', loaded('trackerLoaded'), 'url', page.url,
                  '\n  off rules:', [x for x in sw.evaluate('chrome.declarativeNetRequest.getDynamicRules()') if x['priority'] == 8000],
                  '\n  redirects:', sw.evaluate('self.__redirects'),
                  '\n  scripts:', page.evaluate('performance.getEntriesByType("resource").map(e=>[e.name,e.responseStatus,e.transferSize])'))
            load('https://news.test/')
            print('  after one more load: ad', loaded('adLoaded'), 'tracker', loaded('trackerLoaded'))
        check(page.evaluate('getComputedStyle(document.getElementById("banner")).display') != 'none', 'Off shows ad containers')
        page.bring_to_front()
        send({'action': 'profile', 'id': tid, 'site': 'news.test', 'mode': 'balanced', 'types': [], 'clean': False, 'family': False})
        load('https://news.test/')
        check(not loaded('adLoaded'), 'Balanced blocks again')

        # Strict blocks third-party scripts the lists allow.
        page.bring_to_front()
        send({'action': 'profile', 'id': tid, 'site': 'news.test', 'mode': 'strict', 'types': [], 'clean': False, 'family': False})
        load('https://news.test/')
        check(not loaded('okLoaded'), 'Strict blocks a third-party script')
        page.bring_to_front()
        send({'action': 'profile', 'id': tid, 'site': 'news.test', 'mode': 'balanced', 'types': [], 'clean': False, 'family': False})

        # Malware warning page.
        malware = next(l.strip() for l in (ROOT / 'src' / 'malware.txt').read_text().splitlines()
                       if l.strip() and not l.startswith('#') and not l[0].isdigit())
        page.goto(f'http://{malware}/download?x=1')
        page.wait_for_timeout(500)
        # The warning page loads from this session's own address, so pages
        # can't probe the fixed one to tell that Fari Guard is installed.
        session_id = sw.evaluate('chrome.runtime.dynamicId') or ext_id
        warning_ids = (f'chrome-extension://{ext_id}/', f'chrome-extension://{session_id}/')
        check(page.url.startswith(tuple(base + f'blocked.html#http://{malware}/download?x=1' for base in warning_ids)),
              'malware site opens the warning page')
        check(page.evaluate('document.getElementById("host").textContent') == malware, 'warning names the site')
        page.click('#continue')
        page.wait_for_timeout(800)
        check(page.url.startswith(f'http://{malware}/'), 'Continue anyway opens the site')

        # The warning page can't be framed, or used to unblock a site that isn't malware.
        target = 'https://www.google-analytics.com/analytics.js'
        (tmp / 'www' / 'frame.html').write_text('<!doctype html>' + ''.join(
            f'<iframe src="{base}blocked.html#{target}"></iframe>' for base in warning_ids))
        before_rules = len(sw.evaluate('chrome.declarativeNetRequest.getSessionRules()'))
        load('https://attacker.test/frame.html')
        framed = [f for f in page.frames if f != page.main_frame]
        buttons = sum(f.evaluate('!!document.getElementById("continue")') for f in framed if f.url.startswith('chrome-extension://'))
        check(buttons == 0, 'another site can’t show the warning page in a frame')
        r = send({'action': 'pass', 'url': target})
        check('error' in r, 'only the warning page can ask to continue')
        page.goto(f'chrome-extension://{ext_id}/blocked.html#{target}')
        page.click('#continue')
        page.wait_for_timeout(500)
        check(len(sw.evaluate('chrome.declarativeNetRequest.getSessionRules()')) == before_rules and 'malware list' in page.inner_text('#status'),
              'Continue anyway works only for sites on the malware list')

        # Stand-in for a blocked tag script, with its custom data layer name.
        load('https://shop.test/tag.html')
        check(not page.evaluate('window.realTagManager===1'), 'real Tag Manager script blocked')
        check(page.evaluate('Array.isArray(window.myLayer) && !!window.myLayer[Symbol.for("fari.tagLayer")]'), 'local stand-in runs with the page data layer name')
        stand_in = next(p.name for p in (EXT / 'stand-ins').iterdir())
        reachable = page.evaluate('u=>fetch(u).then(()=>true,()=>false)', f'chrome-extension://{ext_id}/stand-ins/{stand_in}')
        check(not reachable, 'pages can’t probe for the stand-in files')
        reachable = page.evaluate('u=>fetch(u).then(()=>true,()=>false)', f'chrome-extension://{ext_id}/blocked.html')
        check(not reachable, 'pages can’t probe for the warning page')
        send({'action': 'rules', 'custom': '@@||www.googletagmanager.com/gtm.js$important', 'ge': True})
        load('https://shop.test/tag.html')
        check(page.evaluate('window.realTagManager===1'), 'an @@ exception in My filters beats the stand-in')
        send({'action': 'rules', 'custom': '', 'ge': True})

        # A list added by link, then removed.
        r = send({'action': 'addLink', 'url': 'https://lists.test/page.html'})
        check('error' in r and 'web page' in r['error'], 'a web page is refused as a list')
        r = send({'action': 'addLink', 'url': 'http://lists.test/list.txt'})
        check('error' in r and 'HTTPS' in r['error'], 'an http link is refused')
        r = send({'action': 'addLink', 'url': 'https://lists.test/list.txt'})
        check('error' not in r and any(l['label'] == 'Test linked list' for l in r.get('links', [])), 'a list added by link is saved with its title')
        load('https://news.test/')
        check(not loaded('linkedLoaded') and loaded('okLoaded'), 'the linked list blocks its domain')
        name = next(l['name'] for l in r['links'] if l['label'] == 'Test linked list')
        r = send({'action': 'addLink', 'url': 'https://lists.test/hosts.txt'})
        check('error' not in r and len(r.get('links', [])) == 2, 'a hosts file can be added')
        send({'action': 'removeLink', 'name': name})
        load('https://news.test/')
        check(loaded('linkedLoaded'), 'removing the linked list unblocks its domain')

        # My filters.
        r = send({'action': 'rules', 'custom': '||mine-filter.test^\n||star-entity.*/custompath/*.js', 'ge': True})
        check('error' not in r, 'My filters saved')
        load('https://news.test/')
        check(not loaded('mineLoaded'), 'My filters block')
        check(not loaded('starEntityLoaded'), 'a ||name.*/path* filter preserves wildcards')

        # Link cleaning, then any other setting still saves.
        r = send({'action': 'flag', 'key': 'clean', 'value': True})
        check('error' not in r, 'link cleaning turns on ' + str(r.get('error', '')))
        r = send({'action': 'flag', 'key': 'fonts', 'value': True})
        check('error' not in r, 'other settings still save with cleaning on')
        send({'action': 'flag', 'key': 'fonts', 'value': False})
        page.goto('https://links.test/?utm_source=mail&id=5&fbclid=abc')
        check(page.url == 'https://links.test/?id=5', 'tracking parameters removed: ' + page.url)
        page.goto('https://links.test/?utm_source=mail&id=5&token=secret')
        check('token=secret' in page.url and 'utm_source' in page.url, 'a signed link stays exactly as it was')
        page.goto('https://links.test/?id=7')
        check(page.url == 'https://links.test/?id=7', 'an address without tracking parameters is left alone')
        page.bring_to_front()
        send({'action': 'profile', 'id': tid, 'site': 'news.test', 'mode': 'balanced', 'types': [], 'clean': False, 'family': False})
        page.goto('https://news.test/?utm_source=mail')
        check('utm_source' in page.url, 'a site that turns cleaning off keeps its parameters')
        send({'action': 'flag', 'key': 'clean', 'value': False})
        info = send({'action': 'info'})
        check(0 < info['rules']['used'] < info['rules']['limit'], f"dynamic rules within Chrome's limit ({info['rules']['used']} of {info['rules']['limit']})")

        # A list too big for Chrome is refused, and nothing changes.
        before = len(sw.evaluate('chrome.declarativeNetRequest.getDynamicRules()'))
        r = send({'action': 'addLink', 'url': 'https://lists.test/huge.txt'})
        check('error' in r and 'Turn off a list' in r['error'], 'a list over the rule limit is refused ' + str(r.get('error', r.get('links'))))
        check(len(sw.evaluate('chrome.declarativeNetRequest.getDynamicRules()')) == before and
              len(send({'action': 'filters'}).get('links', [])) == 1, 'a refused list leaves rules and settings as they were')

        # A newer EasyList download runs as dynamic rules and the packaged set turns off.
        r = send({'action': 'fetchList', 'name': 'EasyList'})
        check('error' not in r, 'EasyList update downloads ' + str(r.get('error', '')))
        enabled = sw.evaluate('chrome.declarativeNetRequest.getEnabledRulesets()')
        check('easylist' not in enabled and 'easyprivacy' in enabled, 'packaged EasyList turns off for the newer copy')
        load('https://news.test/')
        check(not loaded('freshLoaded') and not loaded('adLoaded') and loaded('okLoaded'), 'the newer EasyList blocks')
        r = send({'action': 'rules', 'custom': '!#if env_firefox\n||fresh-easylist.test^$badfilter\n!#endif\n||allpopup.test^$all', 'ge': True})
        load('https://news.test/')
        check(not loaded('freshLoaded'), '$badfilter in an inactive !#if branch does not cancel a downloaded list rule')
        r = send({'action': 'rules', 'custom': '||fresh-easylist.test^$badfilter\n||allpopup.test^$all', 'ge': True})
        load('https://news.test/')
        check(loaded('freshLoaded'), '$badfilter in My filters cancels a rule in a downloaded list')

        # The worker stops after idling. Rules, counts and element hiding survive.
        cdp = ctx.new_cdp_session(settings)
        cdp.send('ServiceWorker.enable')
        cdp.send('ServiceWorker.stopAllWorkers')
        time.sleep(1)
        load('https://news.test/')
        check(not loaded('adLoaded') and loaded('okLoaded'), 'blocking works after the worker stopped')
        check(page.evaluate('getComputedStyle(document.getElementById("banner")).display') == 'none', 'element hiding works after the worker woke')
        read = send({'action': 'read', 'id': tid, 'site': 'news.test'})
        check(read.get('blocked', 0) >= 2, 'blocked count kept across a worker restart')
        cdp.send('ServiceWorker.stopAllWorkers')
        time.sleep(1)
        page.bring_to_front()
        with ctx.expect_page() as opened:
            page.click('#pop')
        opened.value
        # Ask Chrome: a page handle can miss a close that happens while the worker wakes.
        left = None
        for _ in range(30):
            left = sw_now(ctx).evaluate("chrome.tabs.query({}).then(t=>t.filter(x=>((x.url||'')+(x.pendingUrl||'')).includes('allpopup')).length)")
            if left == 0:
                break
            time.sleep(0.1)
        check(left == 0, 'a pop-up blocked by an $all filter closes, even while the worker wakes')
        r = send({'action': 'drop', 'name': 'EasyList'})
        enabled = sw_now(ctx).evaluate('chrome.declarativeNetRequest.getEnabledRulesets()')
        check('easylist' not in enabled, 'turning EasyList off turns its rules off')
        r = send({'action': 'enable', 'name': 'EasyList'})
        check('error' not in r, 'turning EasyList back on works')
        ctx.close()
    for server in servers:
        server.shutdown()
    print(f'{len(failures)} failed' if failures else 'All Chromium checks passed')
    sys.exit(1 if failures else 0)


if __name__ == '__main__':
    main()
