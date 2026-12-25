"""The page a new install opens (setup.html), in a real Chrome: once, only
then, in the browser's own language, and nothing is downloaded or saved before
Done. A download that fails is named and can be tried again."""
from pathlib import Path
import re
import sys
import time

from kit import Chrome, check, finish
sys.path.insert(0, str(Path(__file__).resolve().parents[3] / 'tests' / 'shared'))
from copies import LISTS, NAMES, copy, host, page as pictures
from setup_page import FIT, WIDE

GERMAN = 'raw.githubusercontent.com/AdguardTeam/FiltersRegistry/master/platforms/extension/ublock/filters/6.txt'
PUBLISHERS = ('raw.githubusercontent.com', 'easylist.to', 'secure.fanboy.co.nz', 'malware-filter.gitlab.io')
NEWS = '<img src="https://ads.doubleclick.net/a.png"><img src="https://german-ads.test/a.png">' + pictures(['newest'])


def publish(chrome):
    """Every publisher has a newer copy than the package. Each names one more host."""
    for name in NAMES:
        chrome.pages[LISTS[name][1]] = ('text/plain', copy(chrome.package, name, 'newest'))
    then = time.strftime('%Y-%m-%dT%H:%M:%S+00:00', time.gmtime(time.time() - 3600))
    chrome.pages[GERMAN] = ('text/plain', f'[Adblock Plus 2.0]\n! Title: AdGuard German filter\n! TimeUpdated: {then}\n||german-ads.test^\n' + ''.join(f'||filler-{n}.test^\n' for n in range(900)))


def start(languages='en-US', **options):
    return Chrome({'news.test/': NEWS}, setup=True, args=['--accept-lang=' + languages], **options)


def opened(chrome):
    """The setup pages that are open now."""
    return [p for p in chrome.context.pages if p.url.endswith('/setup.html')]


def wait(page, condition, seconds=30):
    """Page.wait_for_function runs its condition with eval, which an extension's
    own page doesn't allow."""
    end = time.time() + seconds
    while not page.evaluate(condition):
        assert time.time() < end, f'still waiting for {condition}'
        page.wait_for_timeout(50)


def ready(chrome):
    assert chrome.until(lambda: chrome.asking.wait_for_timeout(20) or opened(chrome), 20), 'the setup page did not open'
    page = opened(chrome)[0]
    wait(page, '!document.body.hidden')
    return page


asked = lambda chrome: sorted({u for u in chrome.hits if u.split('/')[2] in PUBLISHERS})
saved = lambda chrome: chrome.ask("const {setup,language,filters}=await chrome.storage.local.get();return [setup,language||'',Object.keys(filters?.lists||{}).sort().join()]")


def settled(page):
    wait(page, "document.body.dataset.state!=='loading'")
    return page.evaluate('document.body.dataset.state')


def blocked(chrome):
    """What of the news page doesn't load: the ad, what the German list names,
    and what the newest copies of the lists that come with Fari Guard name."""
    chrome.hits.clear()
    chrome.tab('http://news.test/').close()
    hosts = {'ad': 'ads.doubleclick.net', 'German': 'german-ads.test', **{n: host(n, 'newest') for n in NAMES}}
    return [name for name, h in hosts.items() if not any(u.split('/')[2] == h for u in chrome.hits)]


with start('ka-GE,en-US') as chrome:
    page = ready(chrome)
    check(len(opened(chrome)) == 1, 'a new install opens the setup page, once')
    found = page.evaluate("[document.documentElement.lang,document.getElementById('language').value,document.querySelectorAll('input:checked').length]")
    check(found == ['ka', 'ka', 0], f'in the browser’s language, with nothing chosen: {found}')
    check(not asked(chrome) and blocked(chrome) == ['ad'] and saved(chrome) == ['open', '', ''], f'it already blocks, and nothing is downloaded or saved: {asked(chrome)} {saved(chrome)}')
    # Enter chooses, as Space does. It doesn't finish the page.
    page.bring_to_front()
    found = []
    for _ in range(2):
        page.focus('[value=French]')
        page.keyboard.press('Enter')
        page.wait_for_timeout(100)
        found.append(page.evaluate("[document.querySelector('[value=French]').checked,document.body.dataset.state]"))
    check(found == [[True, 'form'], [False, 'form']], f'Enter on a country chooses it: {found}')
    # No connection: what was chosen fails, and what is saved stays whole. All
    # of it with the keyboard.
    for name in PUBLISHERS:
        chrome.pages[name + '/*'] = None
    page.bring_to_front()
    page.focus('[value=German]')
    page.keyboard.press('Space')
    page.focus('.go')
    page.keyboard.press('Enter')
    check(settled(page) == 'error', 'without a connection it says so')
    found = page.evaluate("[document.getElementById('problem').innerText.length>20,document.querySelectorAll('.bad').length,document.querySelector('.go').innerText,document.querySelector('[value=German]').checked]")
    check(found == [True, 1, 'კვლავ ცდა', True], f'and marks what wasn’t downloaded: {found}')
    check(saved(chrome) == ['open', 'ka', ''] and blocked(chrome) == ['ad'], f'the language is saved, the list isn’t, and it still blocks: {saved(chrome)}')
    # Chrome stops the worker halfway. The page says so in its own language.
    publish(chrome)
    ready_list, chrome.pages[GERMAN] = chrome.pages[GERMAN], lambda request: time.sleep(3) or 404
    page.evaluate("document.querySelector('.go').click()")
    chrome.until(lambda: chrome.asking.wait_for_timeout(20) or 'https://' + GERMAN in chrome.hits)
    chrome.sleep_worker()
    found = [settled(page), page.evaluate("document.getElementById('problem').innerText.trim()")]
    check(found[0] == 'error' and found[1] and not re.search('[A-Za-z]{3}', found[1]), f'when the browser stops it halfway, it says so in the language of the page: {found}')
    chrome.pages[GERMAN] = ready_list
    page.bring_to_front()
    page.focus('.go')
    page.keyboard.press('Enter')
    check(settled(page) == 'done' and saved(chrome)[0] == 'done' and 'German' in saved(chrome)[2], f'Try again gets everything: {saved(chrome)}')
    found = page.evaluate("[document.getElementById('setup').hidden,document.activeElement.tagName,document.getElementById('ready').innerText.length>20]")
    check(found == [True, 'H2', True], f'then it says “All set”, also to a screen reader: {found}')
    found = blocked(chrome)
    check(found == ['ad', 'German', *NAMES], f'and the newest copies of all lists are in use: {found}')
    # Not a second time, at the next start.
    chrome.stop()
    chrome.start()
    chrome.asking.wait_for_timeout(1000)
    check(not opened(chrome), 'the next start of the browser doesn’t open it again')
# Done, and then the browser or only the page closes during the download.
with start() as chrome:
    page = ready(chrome)
    publish(chrome)
    german = chrome.pages[GERMAN]
    chrome.pages[GERMAN] = lambda request: time.sleep(2) or german
    done = "document.querySelector('[value=German]').click();document.querySelector('.go').click()"
    page.evaluate(done)
    chrome.until(lambda: chrome.asking.wait_for_timeout(20) or 'https://' + GERMAN in chrome.hits)
    chrome.stop()
    chrome.start()
    check(saved(chrome) == ['open', '', ''] and blocked(chrome) == ['ad'], f'a browser that closes during the download has saved nothing, and it still blocks: {saved(chrome)}')
    page = chrome.open('setup.html')
    wait(page, '!document.body.hidden')
    chrome.hits.clear()
    page.evaluate(done)
    chrome.until(lambda: chrome.asking.wait_for_timeout(20) or 'https://' + GERMAN in chrome.hits)
    page.close()
    check(not opened(chrome) and saved(chrome) == ['open', '', ''], f'the page can be closed during the download: {saved(chrome)}')
    chrome.until(lambda: saved(chrome)[0] == 'done', 20)
    check(saved(chrome)[:2] == ['done', 'en'] and 'German' in saved(chrome)[2] and blocked(chrome) == ['ad', 'German', *NAMES], f'and everything that was chosen is still saved: {saved(chrome)}')
for languages, code in (('de-AT,de', 'de'), ('pt-PT', 'pt-BR'), ('zh-Hant-HK', 'zh-TW'), ('sv-SE', 'en')):
    with start(languages) as chrome:
        page = ready(chrome)
        found = page.evaluate("[document.documentElement.lang,document.getElementById('language').value]")
        check(found == [code, code], f'a browser in {languages} gets {code}: {found}')
        if code != 'en':
            continue
        # What a website can do with the page's address, which it can know here.
        address = page.url
        chrome.pages['probe.test/'] = f'''<title>x</title><script>window.got=[];const done=x=>got.push(x);
          fetch('{address}').then(()=>done('fetched'),()=>done('no fetch'));
          const i=new Image();i.onload=()=>done('picture');i.onerror=()=>done('no picture');i.src='{address.replace('setup.html', 'shield.svg')}';
          const s=document.createElement('link');s.rel='stylesheet';s.onload=()=>done('style');s.onerror=()=>done('no style');s.href='{address.replace('.html', '.css')}';document.documentElement.append(s);
          const f=document.createElement('iframe');f.src='{address}';document.documentElement.append(f);</script>'''
        site = chrome.tab('http://probe.test/')
        site.wait_for_function('got.length===3')
        site.evaluate(f"()=>{{window.open('{address}')}}")
        site.wait_for_timeout(700)
        found, inside = sorted(site.evaluate('got')), [f.url for f in site.frames[1:]]
        check(found == ['no fetch', 'no picture', 'no style'] and not any(u.endswith('/setup.html') for u in inside) and len(opened(chrome)) == 1, f'a website can’t open, frame, read or detect it: {found} {inside} {len(opened(chrome))}')
        # Fits a laptop without scrolling, and a phone.
        for width, height, letters in ((1280, 720, ''), (360, 740, ''), (320, 640, ''), (320, 640, WIDE)):
            page.set_viewport_size({'width': width, 'height': height})
            bad = page.evaluate('async()=>{const view=window,low=innerWidth>1000;' + letters + FIT + '}')
            check(not bad, f'every language and state fits a window of {width} × {height}' + (', also with wide letters' if letters else '') + ''.join('\n     ' + b for b in bad[:12]))
# Everyone else: an install over saved settings, as after an update.
with start('ka', storage={'config': {'autoDefault': True, 'fonts': True}}) as chrome:
    chrome.asking.wait_for_timeout(1000)
    check(not opened(chrome), 'someone with saved settings never sees it')
    page = chrome.open('setup.html')
    page.wait_for_url('**/settings.html')
    check(True, 'and its address leads to Settings')
    check(chrome.ask("return (await chrome.storage.local.get()).setup||null") is None, 'with nothing changed')
finish()
