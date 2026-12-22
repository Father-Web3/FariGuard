"""Pop-ups that go to an ad site close, and every other new tab stays.

Each case has an opener page of its own, clicked once, and an ad address of its
own, so they all run in one browser. NOTE lines only say what happens.
"""
import time

from playwright.sync_api import TimeoutError

from kit import Chrome, check, finish

# Built into Fari Guard, so no list update can change these cases.
AD, ALLOWED, OFF, EXCEPTION = ('https://%s/' % h for h in ('popads.net', 'popcash.net', 'adsterra.com', 'exoclick.com'))
SETTINGS = {'config': {'auto': False, 'autoDefault': True, 'allow': ['popcash.net'], 'sites': {
    'off.test': {'mode': 'off', 'types': [], 'rules': {}}, 'adsterra.com': {'mode': 'off', 'types': [], 'rules': {}},
    'news.test': {'rules': {'exoclick.com|popup': 'allow'}}}}}
PDF = b'%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF'
OPENER = '''<!doctype html><title>News</title><button id=go>go</button> <a id=plain href="https://shop.test/plain">plain</a>
<form method=post><input type=hidden name=a value=1></form>'''
HOP = '<!doctype html>hop<script>setTimeout(()=>{location=location.search.slice(1)},100)</script>'
PAGES = {'news.test/': OPENER, 'off.test/': OPENER, 'popads.net/home': OPENER, 'news.test/file.pdf': ('application/pdf', PDF), 'news.test/hop': HOP, 'hop.test/': HOP,
         'go.test/': lambda r: (302, {'Location': r.url.split('?', 1)[1]}, ''), 'shop.test/*': '<!doctype html><title>Shop</title>shop',
         'shop.test/leaves': f'<!doctype html><title>Shop</title><script>setTimeout(()=>{{location="{AD}later"}},300)</script>',
         # Signing in: a page of the service, then back to the site, which tells its opener and closes itself.
         'accounts.test/authorize': '<!doctype html><script>setTimeout(()=>{location="https://news.test/callback?code=1"},100)</script>',
         'news.test/callback': '<!doctype html><script>opener.postMessage("signed in","*");close()</script>'}
PAGES['push.test/'] = '<!doctype html><title>Push</title>push'
PAGES['push.test/worker.js'] = ('text/javascript', "oninstall=()=>skipWaiting();onfetch=e=>e.respondWith(new Response('ad',{headers:{'content-type':'text/html'}}))")
for host in ('popads.net', 'popcash.net', 'adsterra.com', 'exoclick.com'):
    PAGES[host + '/*'] = '<!doctype html><title>Ad</title>ad'


def blank(then, ms=30, open="window.open('about:blank')"):
    return f"const w={open};" + (f'setTimeout(()=>{{{then}}},{ms})' if ms is not None else then)


def link(target, extra=''):
    return f"const a=document.createElement('a');a.href=AD;a.target='{target}';{extra}document.body.append(a);a.click()"


def form(target):
    return f"const f=document.forms[0];f.action=AD;f.target='{target}';f.submit()"


GO = 'w.location=AD'
WRITTEN = "const w=window.open('');w.document.write('<title>Written</title><p>Report</p>');w.document.close()"
OPENS_BLANK = {
    'in the same moment': blank(GO, None), 'after 0 ms': blank(GO, 0), 'after 30 ms': blank(GO), 'after 500 ms': blank(GO, 500), 'after a second': blank(GO, 1000),
    'opened with about:blank#x': blank(GO, open="window.open('about:blank#x')"), 'opened with about:blank?x': blank(GO, open="window.open('about:blank?x')"),
    'opened with a javascript: address': "window.open('javascript:location=\"'+AD+'\"')",
    'opened without an address': blank(GO, open='window.open()'), 'opened with an empty address': blank(GO, open="window.open('')"),
    'to a site on the warning list': blank("w.location='http://fari-guard-check.adjarabet.top/'"),
    'cut off from its opener': blank('w.opener=null;' + GO), 'with location.replace': blank('w.location.replace(AD)'),
    'opened again by its name': blank("window.open(AD,'one')", open="window.open('about:blank','one')"),
    'a form posts to it': blank(form('two'), open="window.open('about:blank','two')"),
    'a link points to it': blank(link('three'), open="window.open('about:blank','three')"),
    'a window of its own': blank(GO, open="window.open('about:blank','_blank','width=400,height=300')"),
    'a script written into it goes there': "const w=window.open('');w.document.write('<p>Loading</p><script>setTimeout(()=>{location=\"'+AD+'\"},30)<\\/script>');w.document.close()",
    'a refresh written into it goes there': "const w=window.open('about:blank');w.document.write('<meta http-equiv=refresh content=\"0;url='+AD+'\">');w.document.close()",
}
STRAIGHT = {
    'window.open': 'window.open(AD)', 'window.open, noopener': "window.open(AD,'_blank','noopener')", 'a window of its own': "window.open(AD,'_blank','width=400,height=300')",
    'to a site on the warning list': "window.open('http://fari-guard-check.adjarabet.top/')",
    'a link': link('_blank'), 'a link with rel=opener': link('_blank', "a.rel='opener';"), 'a form': form('_blank'),
}
SHOP = "'https://shop.test/x'"
STAYS = {
    'a link to a normal site': link('_blank').replace('AD', SHOP), 'window.open to a normal site': f'window.open({SHOP})',
    'blank, then a normal site': blank(f'w.location={SHOP}'), 'blank, then a normal site after 2 seconds': blank(f'w.location={SHOP}', 2000),
    'about:blank#x, then a normal site': blank(f'w.location={SHOP}', open="window.open('about:blank#x')"),
    'about:blank?x, then a normal site': blank(f'w.location={SHOP}', open="window.open('about:blank?x')"),
    'a javascript: address that goes to a normal site': "window.open('javascript:location=\"https://shop.test/x\"')",
    'blank, and it stays blank': "window.open('about:blank')", 'a blank window the page writes into': WRITTEN,
    'a print window': "const w=window.open('','_blank','width=300,height=300');w.document.write('<title>Receipt</title>12 GEL');w.document.close();w.print=()=>{};w.focus();w.print()",
    'a PDF': "window.open('/file.pdf')", 'blank, then a PDF the page made': blank("fetch('/file.pdf').then(r=>r.blob()).then(b=>{w.location=URL.createObjectURL(b)})"),
    'a normal site that later leaves for an ad site': "window.open('about:blank').location='https://shop.test/leaves'",
    'an ad site in Allow': 'window.open(AD)'.replace('AD', f"'{ALLOWED}'"), 'blank, then an ad site in Allow': blank(f"w.location='{ALLOWED}'"),
    'an ad site set to Off': f"window.open('{OFF}')", 'blank, then an ad site set to Off': blank(f"w.location='{OFF}'"),
    'an ad site with a saved exception': f"window.open('{EXCEPTION}')", 'blank, then an ad site with a saved exception': blank(f"w.location='{EXCEPTION}'"),
    'straight to an ad site, from a site set to Off': ('https://off.test/', 'window.open(AD)'), 'blank, then an ad site, from a site set to Off': ('https://off.test/', blank(GO)),
    'an ad site’s own pop-up': (AD + 'home', 'window.open(AD)'), 'an ad site’s own pop-up that opens blank': (AD + 'home', blank(GO)),
}
UNDECIDED = {
    'blank for 2 seconds, then an ad site': blank(GO, 2000), 'blank for 4 seconds, then an ad site': blank(GO, 4000),
    'a page made from a blob, then an ad site': "window.open(URL.createObjectURL(new Blob(['<script>location=\"'+AD+'\"<\\/script>'],{type:'text/html'})))",
    'another site that redirects to an ad site': "window.open('https://go.test/?'+AD)", 'blank, then another site, then an ad site': "window.open('about:blank').location='https://hop.test/?'+AD",
    'a page of the same site, then an ad site': "window.open('/hop?'+AD)",
}
WATCH = '''()=>{window.born={};window.dead=new Set();
chrome.webNavigation.onCreatedNavigationTarget.addListener(d=>(born[d.sourceTabId]??=[]).push(d.tabId));chrome.tabs.onRemoved.addListener(id=>dead.add(id));}'''


class Openers:
    def __init__(self, chrome):
        self.chrome, self.count = chrome, 0
        chrome.asking.evaluate(WATCH)

    def click(self, js, address='https://news.test/', act=None):
        """Opens a page, clicks in it, and returns its tab and the ad address."""
        self.count += 1
        page, ad = self.chrome.tab(address), f'{AD}v{self.count}'
        page.bring_to_front()
        id = self.chrome.ask('return Math.max(...(await chrome.tabs.query({url:"<all_urls>"})).map(t=>t.id))')
        page.evaluate("js=>{document.getElementById('go').onclick=()=>{(0,eval)(js)}}", f'(()=>{{const AD="{ad}";{js}}})()')
        # Chrome 159 doesn't always answer a click whose page lost the front to
        # its own pop-up. The pop-up tells whether the click arrived.
        try:
            act(page) if act else page.click('#go', timeout=3000)
        except TimeoutError:
            print('  no answer to a click, pop-up opened:', bool(self.new(id)[0]), flush=True)
            if not self.new(id)[0]:
                raise
        return id, ad, page

    def new(self, id):
        """What the page opened: how many tabs, and how many are still there."""
        return self.chrome.asking.evaluate('id=>[(born[id]||[]).length,(born[id]||[]).filter(x=>!dead.has(x)).length]', id)

    def run(self, cases):
        out = {}
        for label, case in cases.items():
            address, js = case if isinstance(case, tuple) else ('https://news.test/', case)
            out[label] = self.click(js, address)
        return out


with Chrome(PAGES, storage=SETTINGS) as chrome:
    print('Chrome', chrome.version, flush=True)
    openers = Openers(chrome)

    # Signing in: blank first, then the service, then back.
    _, _, signing = openers.click("addEventListener('message',e=>{window.got=e.data});const w=window.open('about:blank','_blank','width=500,height=600');"
                                  "setTimeout(()=>{w.location='https://accounts.test/authorize'},30)")
    middle, _, _ = openers.click('', act=lambda page: page.click('#plain', button='middle'))
    blanks, straight, stays, undecided = (openers.run(cases) for cases in (OPENS_BLANK, STRAIGHT, STAYS, UNDECIDED))
    # The worker stops while the pop-up is still blank.
    asleep, _, _ = openers.click(blank(GO, 1000))
    chrome.until(lambda: openers.new(asleep)[0])
    time.sleep(.5)  # Chrome stops a worker after 30 quiet seconds, so what it saves within 300 ms is there
    chrome.sleep_worker()
    waking, _, _ = openers.click('window.open(AD)')
    ended = time.time() + 5
    # What the person opens: a tab of their own, to an ad site.
    own = chrome.tab(AD + 'own')

    def closed(id):
        chrome.until(lambda: openers.new(id)[0] and not openers.new(id)[1], max(0.1, ended - time.time()))
        return openers.new(id)[0] == 1 and openers.new(id)[1] == 0

    for label, (id, _, _) in blanks.items():
        check(closed(id), f'a pop-up that opens blank and then goes to an ad site closes: {label}')
    check(closed(asleep), 'a pop-up that opens blank and then goes to an ad site closes: the worker stopped in between')
    count = chrome.send({'action': 'read', 'id': blanks['after 30 ms'][0], 'site': 'news.test'})
    check(count.get('popups') == 1 and [r['key'] for r in count['rows']] == ['popads.net|popup'], 'it is counted once on the page that opened it, with the ad site’s name')
    for label, (id, _, _) in straight.items():
        check(closed(id), f'a pop-up that goes straight to an ad site closes: {label}')
    check(closed(waking), 'a pop-up that goes straight to an ad site closes: the worker was stopped')
    time.sleep(max(0, ended - time.time()))
    for label, (id, _, _) in stays.items():
        check(openers.new(id) == [1, 1], f'stays open: {label}')
    loaded = {address: chrome.hits.count(address) for address in (ALLOWED, OFF, EXCEPTION, 'https://shop.test/x')}
    ads = [chrome.hits.count(ad) for label, (_, ad, _) in stays.items() if 'AD' in str(STAYS[label])]
    check(list(loaded.values()) == [2, 2, 2, 7] and ads == [1] * 4, f'and each of them loaded its page once ({loaded}, {ads})')
    check(openers.new(middle) == [1, 1], 'stays open: a middle click on a link to a normal site')
    check(signing.evaluate('window.got') == 'signed in', 'signing in through a window that opens blank works')
    texts = [p.inner_text('body') for p in chrome.context.pages if p.url == 'about:blank']
    check('Report' in texts and '12 GEL' in texts, f'what a page wrote into its blank windows is still there ({texts})')
    check(own.url == AD + 'own' and own.title() == 'Ad' and not own.is_closed(), 'stays open: a tab of the person’s own that goes to an ad site')
    for label, (id, ad, _) in undecided.items():
        print(f"NOTE {'stays open' if openers.new(id)[1] else 'closes'}, ad site asked {chrome.hits.count(ad)}: {label}", flush=True)
    asked = sum(any(h == ad for h in chrome.hits) for _, ad, _ in straight.values())
    print(f'NOTE the ad site was asked by {asked} of {len(straight)} pop-ups that went straight there', flush=True)

    # The person goes to an ad site in a blank pop-up, as from the address bar.
    before = set(chrome.context.pages)
    id, _, opener = openers.click("window.open('about:blank')")
    pop_up = chrome.until(lambda: set(chrome.context.pages) - before - {opener}).pop()
    chrome.context.new_cdp_session(pop_up).send('Page.navigate', {'url': AD + 'typed', 'transitionType': 'address_bar'})
    chrome.until(lambda: AD + 'typed' in chrome.hits)
    time.sleep(.5)
    check(openers.new(id) == [1, 1] and pop_up.title() == 'Ad', 'stays open: a blank pop-up in which the person goes to an ad site')

    # A site whose own service worker answers: Chrome reports no request.
    chrome.tab('https://push.test/').evaluate("async()=>{await navigator.serviceWorker.register('/worker.js');await navigator.serviceWorker.ready}")
    chrome.send({'action': 'rules', 'custom': '||push.test^$popup'})
    id, _, _ = openers.click(blank("w.location='https://push.test/ad'"))
    ended = time.time() + 5
    check(closed(id) and 'https://push.test/ad' not in chrome.hits, 'a pop-up that opens blank closes: its site answers from a service worker')

    # With the switch off, both kinds stay.
    chrome.send({'action': 'flag', 'key': 'popups', 'value': False})
    both = openers.run({'straight to an ad site': 'window.open(AD)', 'blank, then an ad site': blank(GO)})
    time.sleep(1)
    for label, (id, _, _) in both.items():
        check(openers.new(id) == [1, 1], f'stays open while closing pop-ups is switched off: {label}')
finish()
