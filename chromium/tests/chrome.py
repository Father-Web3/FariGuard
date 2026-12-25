"""Fari Guard for Chromium in a real Chrome.

Loads chromium/dist/unpacked in a fresh profile and checks, on local pages
served for made-up hostnames, that:

- the packaged rule sets are on and Chrome accepted them,
- ads, trackers and malware hosts are blocked, and ordinary content loads,
- element hiding, the blocked count and Fix this site rows work,
- a Fix this site trial lets one service through, and Undo blocks it again,
- Off on a site lets everything through,
- a known malware or scam site opens the warning page, and Continue anyway works,
- a language chosen in Settings is used there, in the popup and on the warning page,
- a blocked tag script is replaced by the local stand-in,
- a filter list added by link blocks, and removing it unblocks,
- My filters block, and their $badfilter and @@ exceptions win,
- link cleaning removes tracking parameters and keeps signed links,
- the warning page can't be framed, probed by pages or used to unblock other sites,
- a trial ends when the tab leaves the web,
- pop-ups from $all filters close after the worker wakes,
- every regular expression in the rules compiles in Chrome,
- two Settings tabs never undo each other, and a failed save leaves no rule,
- the toolbar shows the profile Chrome applies, inherited ones included,
- an exception lets one exact host through,
- page visits open while page blocking is off, and age notices stay visible,
- the popup only acts on the page in its own window,
- Chrome decides the cases shared with the Firefox build the same way, apart
  from the differences they list (tests/shared/decisions.json),
- the filter Fix this site names is one that Chrome's own rule was made from,
  and the most likely cause comes first.

Run node chromium/build.js first. Needs Playwright for Python and a
Chromium that still loads unpacked extensions from the command line: Chrome
for Testing or Playwright's Chromium (branded Chrome 137+ ignores the flag).
Set FARI_CHROME to its path, or leave it unset for Playwright's Chromium.
Chrome sends every made-up site to free ports on 127.0.0.1, so it needs no
admin rights and several runs can go side by side.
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


def watch(settings, page):
    """Keeps what the page and Chrome said about the last load. The function it
    returns tells it, for a check that fails only now and then."""
    said = []
    page.on('framenavigated', lambda f: said.append(['page', f.url]) if f == page.main_frame else None)
    page.on('response', lambda r: said.append([r.status, r.url]))
    page.on('requestfailed', lambda r: said.append([r.failure, r.url]))
    settings.evaluate('''()=>{window.seen=[];const add=(what,d)=>{seen.push([what,d.url.slice(0,60),d.documentId?.slice(0,6),d.frameId,d.documentLifecycle,Math.round(d.timeStamp)%100000]);seen.splice(0,seen.length-60);};
      chrome.webRequest.onErrorOccurred.addListener(d=>add(d.error,d),{urls:['<all_urls>']});
      chrome.webRequest.onBeforeRedirect.addListener(d=>add('to '+d.redirectUrl.slice(0,90),d),{urls:['<all_urls>']});
      chrome.webNavigation.onCommitted.addListener(d=>add('commit',d));}''')

    def tell():
        print('  page:', page.url, page.evaluate("[document.readyState,document.scripts.length,Object.keys(window).filter(k=>k.endsWith('Loaded'))]"),
              '\n  page said:', said[-30:], '\n  Chrome said:', settings.evaluate('window.seen'))
    return tell


def site(tmp):
    """Local pages, over http and https. Chrome maps every hostname to them."""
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
<script src="https://mykadri.elsewhere.test/v2/preroll/deeper.js"></script>
<script src="https://notmykadri.test/preroll/unrelated.js"></script>
<script src="https://star-entity.test/custompath/foo.js"></script>
<a id="pop" href="https://allpopup.test/" target="_blank">open</a>''')
    (www / 'service.html').write_text('''<!doctype html><title>Service</title>
<script src="https://svc-fix.test/svc.js"></script><script src="https://sub.svc-fix.test/subsvc.js"></script>
<script src="https://cdn.legit-site.test/ok.js"></script>''')
    (www / 'broken.html').write_text('''<!doctype html><title>Broken</title>
<script src="https://securepubads.g.doubleclick.net/tag/js/other.js"></script><img src="https://ads.doubleclick.net/x.gif">
<script src="https://www.google-analytics.com/analytics.js"></script><script src="https://player.svc-fix.test/svc.js"></script>''')
    # A long page that keeps loading.
    (www / 'feed.html').write_text('''<!doctype html><title>Feed</title><main id="feed"></main><script>
const feed=document.getElementById('feed');
const add=(from,count)=>{const all=document.createDocumentFragment();for(let i=from;i<from+count;i++) {
  const card=document.createElement('div');card.className='feed-card';card.id='c'+i;
  card.innerHTML='<b>Story '+i+'</b><span>'+(i%10===3?'Sponsored':'New')+'</span>';all.append(card);}feed.append(all);};
const hidden=()=>[...document.querySelectorAll('.feed-card')].filter(c=>!c.offsetHeight).map(c=>+c.id.slice(1)).join();
add(0,30);</script>''')
    (www / 'svc.js').write_text('window.svcLoaded=1;')
    (www / 'subsvc.js').write_text('window.subsvcLoaded=1;')
    (www / 'movie.html').write_text('''<!doctype html><title>Movie</title><p id="text">Story</p>
<div class="promo-banner">Casino</div><div class="detail-age-warning" id="age">18+ only. <button>Continue</button></div>''')
    (www / 'local-ad-manager').mkdir()
    (www / 'local-ad-manager' / 'index.html').write_text('<!doctype html><title>Ad manager</title><p>Your campaigns</p>')
    (www / 'prebid.json').write_text('{"ok":true}')
    (www / 'prebid.js').write_text('window.prebidLoaded=1;')
    (www / 'preroll').mkdir()
    (www / 'preroll' / 'ad.js').write_text('window.prerollLoaded=1;')
    (www / 'v2' / 'preroll').mkdir(parents=True)
    (www / 'v2' / 'preroll' / 'deeper.js').write_text('window.deeperPrerollLoaded=1;')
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
    (www / 'huge.txt').write_text('! Title: Too big\n' + '\n'.join(f'||big-list-{i}.test/path^' for i in range(30000)) + '\n')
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
    for secure in (False, True):
        server = Server(('127.0.0.1', 0), handler)
        if secure:
            context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
            context.minimum_version = ssl.TLSVersion.TLSv1_2
            context.load_cert_chain(cert, key)
            server.socket = context.wrap_socket(server.socket, server_side=True)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        servers.append(server)
    return servers


def causes(ctx, settings, page, send, ext_id):
    """Fix this site: the filter behind each block, checked against the rule
    Chrome itself names, and the popup with the most likely cause first."""
    url = 'https://broken.test/broken.html'
    r = send({'action': 'rules', 'custom': '/svc.js$script,third-party'})
    assert 'error' not in r, r
    page.bring_to_front()
    page.goto(url)
    page.wait_for_timeout(1000)
    tab = settings.evaluate('u=>chrome.tabs.query({}).then(t=>t.find(x=>(x.url||"").startsWith(u)).id)', url)
    rows = {}
    for _ in range(4):
        rows = {x['key']: x for x in send({'action': 'explain', 'id': tab, 'site': 'broken.test'}).get('rows', [])}
        if len(rows) >= 4:
            break
        print('  rows so far:', list(rows), 'refreshing')
        page.goto(url)
        page.wait_for_timeout(1000)

    def by(key):
        return [(b['list'], b['filter'], b.get('best', False)) for b in rows.get(key, {}).get('by', [])]

    check(by('player.svc-fix.test|script') == [('My filters', '/svc.js$script,third-party', True)], f"My filters is named as a best match ({by('player.svc-fix.test|script')})")
    check(by('www.google-analytics.com|script') == [('', '', False)], 'a local stand-in is certain')
    # Chrome says which rule it used. The filter shown must be one it was made from.
    packaged = {f.stem: {x['id']: x for x in json.loads(f.read_text())} for f in (EXT / 'rules').glob('*.json') if f.name != 'stats.json'}
    sample = [m for m in re.findall(r'^\|\|([a-z0-9.-]+)\^$', (ROOT / 'src' / 'easyprivacy.txt').read_text(), re.M)][::1500]
    page.evaluate('hosts=>Promise.all(hosts.map(h=>fetch("https://"+h+"/x").catch(()=>{})))', sample)
    page.wait_for_timeout(500)
    rows = {x['key']: x for x in send({'action': 'explain', 'id': tab, 'site': 'broken.test'}).get('rows', [])}
    wrong, same = [], 0
    for host in sample:
        found = settings.evaluate('r=>chrome.declarativeNetRequest.testMatchOutcome(r)', {
            'url': f'https://{host}/x', 'type': 'xmlhttprequest', 'initiator': 'https://broken.test', 'topUrl': url})['matchedRules']
        rule = packaged[found[0]['rulesetId']][found[0]['ruleId']] if found and found[0]['rulesetId'] in packaged else {}
        shown = by(host + '|xmlhttprequest')
        name = shown[0][1].lstrip('|').partition('^')[0] if shown else ''
        # Chrome may have used another filter of the same rank.
        same += name in rule.get('condition', {}).get('requestDomains', [])
        if not shown or not shown[0][2] or rule.get('priority') != 1000 or not (host == name or host.endswith('.' + name)):
            wrong.append((host, shown))
    check(len(sample) > 20 and not wrong and same >= len(sample) * 0.8,
          f'best matches agree with Chrome: {same} of {len(sample)} name the very rule it used {wrong[:3] or ""}')
    # The popup, for that tab.
    popup = ctx.new_page()
    popup.add_init_script('const find=chrome.tabs.query.bind(chrome.tabs);chrome.tabs.query=()=>find({url:"https://broken.test/*"});')
    popup.goto(f'chrome-extension://{ext_id}/popup.html')
    popup.click('#repair')
    popup.wait_for_selector('#rows .row')
    first = popup.inner_text('#rows .row')
    check(first.startswith('Most likely cause\nplayer.svc-fix.test') and 'Best match' in first and '/svc.js$script,third-party' in first and
          'Allowing it lets broken.test load all scripts from player.svc-fix.test.' in first, 'the popup puts the broken player first, with its filter and what allowing it does')
    if not first.startswith('Most likely cause\nplayer.svc-fix.test'):
        print(first)
    popup.close()
    send({'action': 'rules', 'custom': ''})


def languages(ctx, page, settings, ext_id, send):
    """A scam site from Fari List opens the warning page. Then the same, the
    popup and Settings in Georgian, which Chrome itself doesn't offer."""
    def visit():
        page.goto('http://login.adjarabet.top/')
        page.wait_for_timeout(600)
        return page.inner_text('body')

    text = visit()
    check('known for scams' in text and 'login.adjarabet.top is on Fari List' in text, 'a scam site named by Fari List opens the warning page')
    own = ctx.new_page()
    own.goto(f'chrome-extension://{ext_id}/settings.html#lists')
    own.wait_for_timeout(700)
    check(own.input_value('#language') == 'en' and own.inner_text('#t-lists') == 'Filter lists', 'English is the default')
    own.select_option('#language', 'ka')
    own.wait_for_timeout(500)
    words = json.loads((ROOT / 'src' / 'language-ka.json').read_text())
    shown = own.inner_text('body')
    check(own.inner_text('#t-lists') == words['Filter lists'] and words['Built in'] in shown and words['Georgian'] in shown and 'Built-in' not in shown,
          'Settings changes to Georgian at once')
    check(own.evaluate('document.documentElement.lang') == 'ka' and own.evaluate('Lang.date(Date.UTC(2026,11,22,12))') == '22.12.2026', 'dates are written the Georgian way')
    settings.wait_for_timeout(300)
    check(settings.input_value('#language') == 'ka', 'another Settings tab follows')
    popup = ctx.new_page()
    popup.add_init_script('const find=chrome.tabs.query.bind(chrome.tabs);chrome.tabs.query=()=>find({url:"https://attacker.test/*"});')
    tab = ctx.new_page()
    tab.goto('https://attacker.test/page.html')
    popup.goto(f'chrome-extension://{ext_id}/popup.html')
    popup.wait_for_timeout(500)
    check(popup.inner_text('#protect') == words['Protection'] and popup.inner_text('#state') == words['Protected'] and
          popup.inner_text('#description').startswith(words['Block known ads, trackers and selected ad placements.']), 'the popup is in Georgian')
    # The tool keeps its words in a closed part of the page, so read what it is sent.
    popup.evaluate("(()=>{const send=chrome.tabs.sendMessage;chrome.tabs.sendMessage=(id,m)=>{window.sent=m;return send.call(chrome.tabs,id,m);};window.close=()=>{};})()")
    popup.click('#pick')
    tab.wait_for_timeout(300)
    hint = ' '.join((popup.evaluate('window.sent?.words') or {}).values())
    check(words['Click to hide on this site'] in hint or words['Tap what you want to hide'] in hint, f'so is the tool that hides elements ({hint})')
    popup.close()
    tab.close()
    text = visit()
    check(words['This site is known for scams'] in text and words['Continue anyway'] in text, 'so is the warning page')
    page.wait_for_timeout(700)
    page.click('#continue')
    page.wait_for_timeout(800)
    check(page.url.startswith('http://login.adjarabet.top/'), 'Continue anyway opens a scam site')
    own.reload()
    own.wait_for_timeout(500)
    check(own.input_value('#language') == 'ka', 'the choice stays')
    own.select_option('#language', 'en')
    own.wait_for_timeout(300)
    check(own.inner_text('#t-lists') == 'Filter lists' and 'Built in' in own.inner_text('body'), 'and changes back to English')
    own.close()
    send({'action': 'drop', 'name': 'Georgian'})
    page.goto('http://second.adjarabet.top/')
    page.wait_for_timeout(500)
    check(page.url.startswith('http://second.adjarabet.top/'), 'without Fari List its scam sites open')
    send({'action': 'enable', 'name': 'Georgian'})


def shared_cases(settings, send):
    """tests/shared/decisions.json, decided by Chrome from the rules the worker
    made. testMatchOutcome is there for unpacked extensions only."""
    shared = json.loads((ROOT.parent / 'tests' / 'shared' / 'decisions.json').read_text())

    def hosts(name):
        return [l.strip() for l in (ROOT / 'src' / name).read_text().splitlines() if l.strip() and l[0] not in '#!']

    listed, privacy = set(hosts('light.txt')), (ROOT / 'src' / 'easyprivacy.txt').read_text()
    # A host that only EasyList blocks, and one on the malware list.
    only = next(h for h in re.findall(r'^\|\|([a-z0-9-]+\.[a-z]+)\^$', (ROOT / 'src' / 'easylist.txt').read_text(), re.M)
                if h not in listed and h not in privacy)
    named = {'{malware}': next(h for h in hosts('malware.txt') if h.count('.') == 1), '{easylist}': only}

    def fill(text):
        return re.sub(r'\{\w+\}', lambda m: named[m.group()], text)

    packaged = {f.stem: {r['id']: r for r in json.loads(f.read_text())} for f in (EXT / 'rules').glob('*.json') if f.name != 'stats.json'}
    defaults = send({'action': 'info'})['config']
    ran, wrong = 0, []
    for group in shared['groups']:
        config = {**defaults, 'auto': False, 'block': [], 'allow': [], 'sites': {}, 'families': {}, **group.get('settings', {})}
        for name in group.get('off', []):
            send({'action': 'drop', 'name': name})
        r = send({'action': 'rules', 'custom': '\n'.join(map(fill, group.get('filters', [])))})
        assert 'error' not in r, r
        # Settings as a settings file and the popup would save them.
        r = send({'action': 'import', 'block': '\n'.join(config['block']), 'allow': '\n'.join(config['allow']),
                  'flags': {k: config[k] for k in ('clean', 'fonts', 'documents', 'malware')}})
        assert 'error' not in r, r
        put_sites(settings, config['sites'], config['families'])
        dynamic = {x['id']: x for x in settings.evaluate('chrome.declarativeNetRequest.getDynamicRules()')}
        for case in group['requests']:
            url, page = fill(case['url']), case.get('page', 'https://news.test/')
            request = {'url': url, 'type': case['type'], 'initiator': case.get('frame', page).rstrip('/'), 'method': case.get('method', 'GET').lower()}
            if case['type'] != 'main_frame':
                request['topUrl'] = page
            if url.startswith('ws'):
                request.pop('method')
            found = settings.evaluate('r=>chrome.declarativeNetRequest.testMatchOutcome(r)', request)['matchedRules']
            rule = None
            if found:
                rule = (dynamic if found[0]['rulesetId'] == '_dynamic' else packaged[found[0]['rulesetId']])[found[0]['ruleId']]
            got = outcome(rule, url)
            expect = case['expect'] if isinstance(case['expect'], str) else case['expect']['chromium']
            ran += 1
            if got != expect:
                wrong.append(f"{group['name']}: {case['type']} {url} on {page} gave {got}, not {expect}")
        put_sites(settings, {}, {})
        for name in group.get('off', []):
            send({'action': 'enable', 'name': name})
    check(not wrong, f'Chrome decides {ran} cases shared with the Firefox build as listed')
    for line in wrong:
        print('  ' + line)
    send({'action': 'rules', 'custom': ''})
    send({'action': 'import', 'block': '', 'allow': '', 'flags': {k: defaults[k] for k in ('clean', 'fonts', 'documents', 'malware')}})


def fari_list(settings):
    """The requests captured for Fari List (tests/shared/fari-list.json), decided
    by Chrome from the rules in use. Its scam sites get the warning page."""
    captured = json.loads((ROOT.parent / 'tests' / 'shared' / 'fari-list.json').read_text())
    packaged = {f.stem: {r['id']: r for r in json.loads(f.read_text())} for f in (EXT / 'rules').glob('*.json') if f.name != 'stats.json'}
    dynamic = {x['id']: x for x in settings.evaluate('chrome.declarativeNetRequest.getDynamicRules()')}
    wrong, ran = [], 0
    for expect in ('block', 'allow'):
        for url, kind, page in captured[expect]:
            # Chrome has no rule for pop-ups: the worker closes those.
            if kind == 'popup':
                continue
            request = {'url': url, 'type': kind, 'initiator': re.match(r'https?://[^/]+', page).group()}
            if kind != 'main_frame':
                request['topUrl'] = page
            found = settings.evaluate('r=>chrome.declarativeNetRequest.testMatchOutcome(r)', request)['matchedRules']
            rule = (dynamic if found[0]['rulesetId'] == '_dynamic' else packaged[found[0]['rulesetId']]).get(found[0]['ruleId']) if found else None
            ran += 1
            if (rule is not None and rule['action']['type'] in ('block', 'redirect')) != (expect == 'block'):
                wrong.append(f'{kind} {url} on {page} should be {expect}')
    check(not wrong, f'Chrome blocks the ads captured for Fari List and lets films and players through ({ran} requests)')
    for line in wrong:
        print('  ' + line)


def put_sites(settings, sites, families):
    """Saved sites have no import. Write them where the worker keeps them, let
    it start again from there, and wait until Chrome's rules follow."""
    settings.evaluate('''async ([sites,families])=>{
      const {config}=await chrome.storage.local.get('config');
      await chrome.storage.local.set({config:{...config,sites,families}});
      await chrome.storage.session.remove('settled');}''', [sites, families])
    cdp = settings.context.new_cdp_session(settings)
    cdp.send('ServiceWorker.enable')
    cdp.send('ServiceWorker.stopAllWorkers')
    cdp.detach()
    names = sorted(n for n, p in {**families, **sites}.items() if p.get('mode') not in (None, 'balanced') or p.get('rules'))
    settings.evaluate('''async names=>{
      for(let i=0;i<100;i++) {
        await browser.runtime.sendMessage({action:'info'});
        const rules=await chrome.declarativeNetRequest.getDynamicRules(), text=JSON.stringify(rules.filter(r=>r.id<100000));
        const {settled}=await chrome.storage.session.get('settled');
        if(settled && names.every(n=>text.includes('"'+n+'"'))) return;
        await new Promise(done=>setTimeout(done,50));
      }
      throw Error('rules did not follow');}''', names)


def outcome(rule, url):
    """A rule in the words of decisions.json."""
    action = rule['action'] if rule else {'type': 'allow'}
    if action['type'] == 'block':
        return 'block'
    if action['type'] != 'redirect':
        return 'allow'
    redirect = action['redirect']
    if 'extensionPath' in redirect:
        return 'replace'
    if 'regexSubstitution' in redirect:
        return 'warn'
    removed = redirect['transform']['queryTransform']['removeParams']
    return 'clean' if any(p.split('=')[0] in removed for p in url.partition('?')[2].split('&')) else 'allow'


def settings_and_scope(ctx, settings, page, send, ext_id):
    """Settings saved from several places, profiles that subdomains inherit,
    and what stays reachable. Asks Chrome from the Settings page, because a
    worker that was stopped is a new object to Playwright each time."""
    def ask(expression, arg=None):
        return settings.evaluate(expression, arg)

    def load(url):
        page.bring_to_front()
        page.goto(url)
        page.wait_for_timeout(800)

    def loaded(name):
        return page.evaluate(f'window.{name}===1')

    def tab(url_prefix):
        return ask('u=>chrome.tabs.query({}).then(t=>t.filter(x=>(x.url||"").startsWith(u)).map(x=>x.id)[0])', url_prefix)

    def act(action, url, **extra):
        page.bring_to_front()
        host = url.split('/')[2]
        return send({'action': action, 'id': tab(url), 'site': host, **extra})

    def profile(url, mode, family=False):
        return act('profile', url, mode=mode, types=[], clean=False, family=family)

    def config():
        return send({'action': 'info'})['config']

    send({'action': 'rules', 'custom': ''})
    settings.reload()
    settings.wait_for_function('!document.getElementById("save").disabled')
    tell = watch(settings, page)

    # Two Settings tabs. The second one was open, with an unsaved edit, when
    # the first one changed things.
    other = ctx.new_page()
    other.goto(f'chrome-extension://{ext_id}/settings.html')
    other.wait_for_function('!document.getElementById("save").disabled')
    other.evaluate('document.getElementById("block").value="tab-two.test"')
    settings.evaluate('for (const k of ["auto","malware"]) document.getElementById(k).click()')
    settings.wait_for_timeout(1500)
    before = config()
    check(before['auto'] is False and before['malware'] is False, 'switches save on their own')
    other.evaluate('document.getElementById("save").click()')
    other.wait_for_timeout(1500)
    after = config()
    check(after['auto'] is False and after['malware'] is False and after['block'] == ['tab-two.test'],
          'saving domains in an older Settings tab leaves newer choices alone')
    check(not other.evaluate('document.getElementById("auto").checked||document.getElementById("malware").checked'),
          'the older tab shows the newer choices')
    settings.wait_for_timeout(300)
    check(settings.evaluate('document.getElementById("block").value') == 'tab-two.test', 'the first tab shows the saved domains')
    other.evaluate('document.getElementById("customRules").value="||tab-two-filter.test^"')
    send({'action': 'drop', 'name': 'Georgian'})
    send({'action': 'rules', 'custom': '||tab-one-filter.test^', 'was': ''})
    other.wait_for_timeout(500)
    other.evaluate('document.getElementById("saveRules").click()')
    other.wait_for_timeout(1500)
    lists = send({'action': 'filters'})
    check(lists['custom'] == '||tab-one-filter.test^' and 'Georgian' not in lists['enabled'],
          'My filters from an older tab don’t replace newer ones or switch lists back on')
    check(other.evaluate('document.getElementById("customRules").value') == '||tab-two-filter.test^' and
          'another Settings tab' in other.evaluate('document.getElementById("bannerText").textContent'),
          'the older tab keeps its text and says what happened')
    other.evaluate('document.querySelector("#bannerActions .primary")?.click()')
    other.wait_for_timeout(1500)
    check(send({'action': 'filters'})['custom'] == '||tab-two-filter.test^', 'the person can then replace the filters')
    budget = settings.evaluate('document.getElementById("budget").textContent')
    used = send({'action': 'info'})['rules']['used']
    check(f'{used:,} of' in budget, f'the rule count in Settings is current ({used})')
    other.close()
    settings.evaluate('for (const k of ["auto","malware"]) document.getElementById(k).click()')
    settings.wait_for_timeout(1500)
    send({'action': 'enable', 'name': 'Georgian'})
    send({'action': 'domains', 'block': '', 'allow': ''})

    # A save that fails after Chrome took the rule.
    worker = ctx.service_workers[-1] if ctx.service_workers else None
    broke = False
    if worker:
        try:
            worker.evaluate('''()=>{const set=chrome.storage.local.set.bind(chrome.storage.local);
              chrome.storage.local.set=o=>{if('wake' in o) {chrome.storage.local.set=set;return Promise.reject(Error('disk full'));} return set(o);};}''')
            broke = True
        except Exception as e:
            print('  skipped the failed-save check, the worker was replaced:', str(e).splitlines()[0])
    if broke:
        r = send({'action': 'rules', 'custom': '||svc-fix.test^'})
        load('https://page.test/service.html')
        check('disk full' in str(r.get('error')) and loaded('svcLoaded'), 'a filter that couldn’t be saved doesn’t block')

    # One service, by its exact host. What the browser reports, in case a row is missing.
    ask('''()=>{window.events=[];const short=d=>[d.url.slice(0,48),d.documentId?.slice(0,6),d.frameId,d.parentFrameId,d.documentLifecycle,Math.round(d.timeStamp)%100000];
      chrome.webRequest.onErrorOccurred.addListener(d=>window.events.push(['blocked',...short(d)]),{urls:['https://*.svc-fix.test/*']});
      chrome.webNavigation.onCommitted.addListener(d=>window.events.push(['commit',...short(d)]));}''')
    r = send({'action': 'rules', 'custom': '||svc-fix.test^'})
    check('error' not in r, 'the same filter saves afterwards')
    load('https://page.test/service.html')
    check(not loaded('svcLoaded') and not loaded('subsvcLoaded'), 'the filter blocks the service and its subdomain')
    # A slow machine can report a blocked request late, and the popup then says
    # to refresh. Do that, as a person would. The log says when it happens.
    for _ in range(4):
        r = act('test', 'https://page.test/service.html', key='svc-fix.test|script', seconds=300)
        if 'Refresh' not in str(r.get('error')):
            break
        print('  the row was missing, refreshing')
        load('https://page.test/service.html')
    load('https://page.test/service.html')
    ok = r.get('ok') is True and loaded('svcLoaded') and not loaded('subsvcLoaded')
    check(ok, 'a trial lets only that exact host through')
    if not ok:
        print('  test reply:', r, 'svc', loaded('svcLoaded'), 'subsvc', loaded('subsvcLoaded'),
              '\n  rows:', act('read', 'https://page.test/service.html').get('rows'),
              '\n  session rules:', ask('()=>chrome.declarativeNetRequest.getSessionRules()'),
              '\n  events:', ask('()=>window.events'))
    act('keep', 'https://page.test/service.html')
    load('https://page.test/service.html')
    check(loaded('svcLoaded') and not loaded('subsvcLoaded'), 'a kept exception lets only that exact host through')
    send({'action': 'forget', 'site': 'page.test'})
    send({'action': 'rules', 'custom': ''})

    # Profiles reach subdomains, and the toolbar says so.
    load('https://parent.test/')
    profile('https://parent.test/', 'off')
    load('https://child.parent.test/')
    read = act('read', 'https://child.parent.test/')
    check(loaded('adLoaded') and loaded('trackerLoaded') and read['mode'] == 'off' and read.get('from') == 'parent.test',
          f"a subdomain of a site that is Off shows Off, set on that site ({read['mode']})")
    profile('https://child.parent.test/', 'balanced')
    load('https://child.parent.test/')
    read = act('read', 'https://child.parent.test/')
    check(not loaded('adLoaded') and read['mode'] == 'balanced', 'a subdomain with its own profile is protected again')
    load('https://parent.test/')
    read = act('read', 'https://parent.test/')
    ok = loaded('adLoaded') and read['mode'] == 'off'
    if not ok and read['mode'] == 'off':
        # Chrome 145 can go by the page before for a first file (browser/page_start.py).
        print('NOTE its first files went by the rules of the page before: loading it again')
        load('https://parent.test/')
        ok = loaded('adLoaded')
    check(ok, f"its parent stays Off ({read['mode']})")
    if not ok:
        tell()
    load('https://sibling.test/')
    check(not loaded('adLoaded') and act('read', 'https://sibling.test/')['mode'] == 'balanced', 'another site stays protected')
    load('http://localhost/')
    profile('http://localhost/', 'off')
    load('http://localhost/')
    check(loaded('adLoaded') and act('read', 'http://localhost/')['mode'] == 'off', 'Off works on localhost')
    for name in ('parent.test', 'child.parent.test', 'localhost'):
        send({'action': 'forget', 'site': name})

    # What must stay reachable.
    try:
        status = page.goto('https://plain.test/local-ad-manager/').status
    except Exception as e:
        status = str(e).splitlines()[0]
        page.wait_for_timeout(500)  # let the browser's error page settle
    check(status == 200, f'a page whose address looks like an ad opens while page blocking is off ({status})')
    load('https://plain.test/page.html')
    check(page.evaluate("fetch('/prebid.json').then(r=>r.status,()=>'blocked')") == 200, 'prebid.json is not mistaken for prebid.js')
    check(page.evaluate("fetch('/prebid.js').then(r=>r.status,()=>'blocked')") == 'blocked', 'prebid.js is still blocked')
    load('https://mykino.cc/movie.html')
    shown = page.evaluate('[...document.querySelectorAll("#age,#text,.promo-banner")].map(e=>getComputedStyle(e).display!=="none")')
    check(shown == [True, False, True], f'an age notice stays visible while the ad banner is hidden ({shown})')

    # The popup in a window without a website must not pick another window's site.
    with ctx.expect_page() as opened:
        ask('u=>chrome.windows.create({url:u,type:"popup"})', f'chrome-extension://{ext_id}/popup.html')
    popup = opened.value
    popup.wait_for_timeout(1000)
    check(popup.evaluate('document.getElementById("sitePanel").hidden && document.getElementById("status").textContent.includes("isn’t available")'),
          'the popup doesn’t act on another window’s site')
    popup.close()


def main():
    if not (EXT / 'manifest.json').exists():
        sys.exit('Run node chromium/build.js first')
    tmp = Path(tempfile.mkdtemp())
    servers = site(tmp)
    http, https = (server.server_port for server in servers)
    with sync_playwright() as p:
        headed = os.environ.get('FARI_HEADED') == '1'
        options = dict(headless=not headed, args=[
            f'--disable-extensions-except={EXT}', f'--load-extension={EXT}', '--no-proxy-server',
            f'--host-resolver-rules=MAP *:80 127.0.0.1:{http},MAP *:443 127.0.0.1:{https},MAP * 127.0.0.1',
            '--ignore-certificate-errors', '--no-first-run'])
        if os.environ.get('FARI_CHROME'):
            options['executable_path'] = os.environ['FARI_CHROME']
            # Older versions load extensions only in the new headless mode,
            # which Playwright doesn't ask for with a browser of your own.
            options['headless'] = False
            if not headed:
                options['args'].append('--headless=new')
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
        # A new install opens the setup page, once. Closed, it changes nothing.
        for _ in range(50):
            setup = [p for p in ctx.pages if p.url.endswith('/setup.html')]
            if setup:
                break
            settings.wait_for_timeout(100)
        check(len(setup) == 1, f'a new install opens the setup page once ({len(setup)})')
        for tab in setup:
            tab.close()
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

        tell = watch(settings, page)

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
        check(not loaded('deeperPrerollLoaded'), 'a ||name.*/path filter covers more of the host name and deeper folders')
        check(loaded('unrelatedPrerollLoaded'), 'a ||name.*/path filter does not match a name that only ends alike')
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
        check(len(trial_rules) == 2 and all(len(x['condition']['tabIds']) == 1 for x in trial_rules), 'a tab trial adds rules for that tab only')
        if len(trial_rules) != 2:
            print('  test reply:', r, '\n  session rules:', sw.evaluate('chrome.declarativeNetRequest.getSessionRules()'),
                  '\n  rows:', [x['key'] for x in send({'action': 'read', 'id': tid, 'site': 'news.test'}).get('rows', [])])
            tell()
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
        page.wait_for_timeout(700)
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
        page.wait_for_timeout(700)
        page.click('#continue')
        page.wait_for_timeout(500)
        check(len(sw.evaluate('chrome.declarativeNetRequest.getSessionRules()')) == before_rules and 'doesn’t warn' in page.inner_text('#status'),
              'Continue anyway works only for sites Fari Guard warns about')
        languages(ctx, page, settings, ext_id, send)

        # Stand-in for a blocked tag script, with its custom data layer name.
        load('https://shop.test/tag.html')
        check(not page.evaluate('window.realTagManager===1'), 'real Tag Manager script blocked')
        check(page.evaluate('Array.isArray(window.myLayer) && Object.hasOwn(window.myLayer,"push")'), 'local stand-in runs with the page data layer name')
        stand_in = next(p.name for p in (EXT / 'stand-ins').iterdir())
        reachable = page.evaluate('u=>fetch(u).then(()=>true,()=>false)', f'chrome-extension://{ext_id}/stand-ins/{stand_in}')
        check(not reachable, 'pages can’t probe for the stand-in files')
        reachable = page.evaluate('u=>fetch(u).then(()=>true,()=>false)', f'chrome-extension://{ext_id}/blocked.html')
        check(not reachable, 'pages can’t probe for the warning page')
        send({'action': 'rules', 'custom': '@@||www.googletagmanager.com/gtm.js$important'})
        load('https://shop.test/tag.html')
        check(page.evaluate('window.realTagManager===1'), 'an @@ exception in My filters beats the stand-in')
        send({'action': 'rules', 'custom': ''})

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
        r = send({'action': 'rules', 'custom': '||mine-filter.test^\n||star-entity.*/custompath/*.js'})
        check('error' not in r, 'My filters saved')
        load('https://news.test/')
        check(not loaded('mineLoaded'), 'My filters block')
        check(not loaded('starEntityLoaded'), 'a ||name.*/path* filter preserves wildcards')

        # Text filters on a growing page: new, changed and returning items.
        send({'action': 'rules', 'custom': 'feed.test##.feed-card:has-text(Sponsored)'})

        def shows(expected, label):
            seen = ''
            for _ in range(40):
                seen = page.evaluate('hidden()')
                if seen == ','.join(map(str, expected)):
                    break
                page.wait_for_timeout(100)
            check(seen == ','.join(map(str, expected)), label)

        page.goto('https://feed.test/feed.html')
        shows([3, 13, 23], 'a text filter hides the matching items')
        page.evaluate('add(30,60)')
        shows([3, 13, 23, 33, 43, 53, 63, 73, 83], 'and those that load later')
        page.evaluate('''()=>{c3.lastChild.textContent='New';c5.lastChild.textContent='Sponsored';
          window.away=c13;away.remove();c23.remove();}''')
        page.wait_for_timeout(600)
        page.evaluate('''()=>{away.lastChild.textContent='New';feed.append(away);add(90,30);}''')
        shows([5, 33, 43, 53, 63, 73, 83, 93, 103, 113], 'and follows items that change, leave and come back')
        send({'action': 'rules', 'custom': '||mine-filter.test^\n||star-entity.*/custompath/*.js'})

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
        r = send({'action': 'rules', 'custom': '!#if env_firefox\n||fresh-easylist.test^$badfilter\n!#endif\n||allpopup.test^$all'})
        load('https://news.test/')
        check(not loaded('freshLoaded'), '$badfilter in an inactive !#if branch does not cancel a downloaded list rule')
        r = send({'action': 'rules', 'custom': '||fresh-easylist.test^$badfilter\n||allpopup.test^$all'})
        load('https://news.test/')
        check(loaded('freshLoaded'), '$badfilter in My filters cancels a rule in a downloaded list')

        cdp = ctx.new_cdp_session(settings)
        cdp.send('ServiceWorker.enable')

        # With a downloaded list among Chrome's dynamic rules, a filter works
        # as a session rule first. Stop the worker before it has moved.
        def rule_ids(kind):
            return settings.evaluate(f'chrome.declarativeNetRequest.get{kind}Rules()'
                                     '.then(l=>l.filter(r=>(r.condition.requestDomains||[]).includes("mine-filter.test")).map(r=>r.id))')

        send({'action': 'rules', 'custom': '||allpopup.test^$all'})
        load('https://news.test/')
        check(loaded('mineLoaded'), 'the service loads before it has a filter')
        r = settings.evaluate('''async m=>{const r=await browser.runtime.sendMessage(m);
          return {error:r.error,session:(await chrome.declarativeNetRequest.getSessionRules()).filter(x=>x.id>1900000000 && x.id<1900001000).length};}''',
                              {'action': 'rules', 'custom': '||allpopup.test^$all\n||mine-filter.test^'})
        cdp.send('ServiceWorker.stopAllWorkers')
        check(not r.get('error') and r['session'] > 0, 'a filter added beside a downloaded list works at once as a session rule')
        load('https://news.test/')
        check(not loaded('mineLoaded') and loaded('okLoaded'), 'it blocks although the worker stopped right after saving it')
        send({'action': 'info'})
        for _ in range(50):
            if rule_ids('Dynamic') and not rule_ids('Session'):
                break
            time.sleep(0.2)
        check(rule_ids('Dynamic') and not rule_ids('Session'), 'the next worker moves it to the lasting rules')
        r = send({'action': 'rules', 'custom': '||allpopup.test^$all'})
        load('https://news.test/')
        check('error' not in r and loaded('mineLoaded') and not loaded('freshLoaded'), 'removing it lets the service load, and the downloaded list still blocks')

        # The worker stops after idling. Rules, counts and element hiding survive.
        cdp.send('ServiceWorker.stopAllWorkers')
        time.sleep(1)
        load('https://news.test/')
        check(not loaded('adLoaded') and loaded('okLoaded'), 'blocking works after the worker stopped')
        check(page.evaluate('getComputedStyle(document.getElementById("banner")).display') == 'none', 'element hiding works after the worker woke')
        for _ in range(4):
            read = send({'action': 'read', 'id': tid, 'site': 'news.test'})
            if read.get('blocked', 0) >= 2:
                break
            # See the note in settings_and_scope.
            print('  counted', read.get('blocked'), 'refreshing')
            load('https://news.test/')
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
            left = settings.evaluate("chrome.tabs.query({}).then(t=>t.filter(x=>((x.url||'')+(x.pendingUrl||'')).includes('allpopup')).length)")
            if left == 0:
                break
            time.sleep(0.1)
        check(left == 0, 'a pop-up blocked by an $all filter closes, even while the worker wakes')
        r = send({'action': 'drop', 'name': 'EasyList'})
        enabled = settings.evaluate('chrome.declarativeNetRequest.getEnabledRulesets()')
        check('easylist' not in enabled, 'turning EasyList off turns its rules off')
        r = send({'action': 'enable', 'name': 'EasyList'})
        check('error' not in r, 'turning EasyList back on works')
        settings_and_scope(ctx, settings, page, send, ext_id)
        causes(ctx, settings, page, send, ext_id)
        shared_cases(settings, send)
        fari_list(settings)
        ctx.close()
    for server in servers:
        server.shutdown()
    print(f'{len(failures)} failed' if failures else 'All Chromium checks passed')
    sys.exit(1 if failures else 0)


if __name__ == '__main__':
    main()
