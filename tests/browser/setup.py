"""The page a new install opens (setup.html), in a real Firefox: once, only
then, in the browser's own language, and nothing is downloaded or saved before
Done. A download that fails is named and can be tried again."""
from pathlib import Path
import sys
import time
from threading import Event

from kit import Fox, check, finish
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'shared'))
from copies import LISTS, NAMES, copy, host, page
from setup_page import FIT, WIDE

GERMAN = 'raw.githubusercontent.com/AdguardTeam/FiltersRegistry/master/platforms/extension/ublock/filters/6.txt'
PUBLISHERS = ('raw.githubusercontent.com', 'easylist.to', 'secure.fanboy.co.nz', 'malware-filter.gitlab.io')
NEWS = '<img src="https://ads.doubleclick.net/a.png"><img src="https://german-ads.test/a.png">' + page(['newest'])


def publish(fox):
    """Every publisher has a newer copy than the package. Each names one more host."""
    for name in NAMES:
        fox.pages[LISTS[name][1]] = ('text/plain', copy(fox.package, name, 'newest'))
    then = time.strftime('%Y-%m-%dT%H:%M:%S+00:00', time.gmtime(time.time() - 3600))
    fox.pages[GERMAN] = ('text/plain', f'[Adblock Plus 2.0]\n! Title: AdGuard German filter\n! TimeUpdated: {then}\n||german-ads.test^\n' + ''.join(f'||filler-{n}.test^\n' for n in range(900)))


def start(languages='en-US', **options):
    return Fox({'news.test/': NEWS}, setup=True, prefs={'intl.accept_languages': languages}, **options)


def opened(fox):
    """The setup pages that are open now."""
    return fox.background("return Promise.all(browser.extension.getViews({type:'tab'}).filter(w=>w.location.pathname==='/setup.html').map(async w=>(await w.browser.tabs.getCurrent()).active))")


def ready(fox):
    assert fox.until(lambda: 'setup' in fox.known, 20), 'the setup page did not open'
    fox.until(lambda: fox.page('setup', 'return !document.body.hidden'))


asked = lambda fox: sorted({u for u in fox.hits if u.split('/')[2] in PUBLISHERS})
saved = lambda fox: fox.background("const {setup,language,filters}=await browser.storage.local.get();return [setup,language||'',Object.keys(filters?.lists||{}).sort().join()]")
state = lambda fox: fox.page('setup', 'return document.body.dataset.state')
press = lambda fox, *what: fox.page('setup', ''.join(f'document.querySelector({w!r}).click();' for w in what))
settled = lambda fox: fox.until(lambda: state(fox) != 'loading', 30) and state(fox)


def blocked(fox):
    """What of the news page doesn't load: the ad, what the German list names,
    and what the newest copies of the lists that come with Fari Guard name."""
    fox.hits.clear()
    fox.driver.get('http://news.test/')
    hosts = {'ad': 'ads.doubleclick.net', 'German': 'german-ads.test', **{n: host(n, 'newest') for n in NAMES}}
    return [name for name, h in hosts.items() if not any(u.split('/')[2] == h for u in fox.hits)]


with start('ka-GE,en-US') as fox:
    ready(fox)
    check(opened(fox) == [True], f'a new install opens the setup page in front, once: {opened(fox)}')
    found = fox.page('setup', "return [document.documentElement.lang,document.getElementById('language').value,document.querySelectorAll('input:checked').length]")
    check(found == ['ka', 'ka', 0], f'in the browser’s language, with nothing chosen: {found}')
    check(not asked(fox) and blocked(fox) == ['ad'] and saved(fox) == ['open', '', ''], f'it already blocks, and nothing is downloaded or saved: {asked(fox)} {saved(fox)}')
    # Enter chooses, as Space does. It doesn't finish the page.
    found = fox.page('setup', """const box=document.querySelector('[value=French]'), seen=[];
      for(let i=0;i<2;i++) {box.focus();seen.push(box.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true})),box.checked);}
      return [...seen,document.body.dataset.state]""")
    check(found == [False, True, False, False, 'form'], f'Enter on a country chooses it: {found}')
    # No connection: what was chosen fails, and what is saved stays whole.
    for name in PUBLISHERS:
        fox.pages[name + '/*'] = None
    press(fox, '[value=German]', '.go')
    check(settled(fox) == 'error', 'without a connection it says so')
    found = fox.page('setup', "return [document.getElementById('problem').innerText.length>20,document.querySelectorAll('.bad').length,document.querySelector('.go').innerText,document.querySelector('[value=German]').checked]")
    check(found == [True, 1, 'კვლავ ცდა', True], f'and marks what wasn’t downloaded: {found}')
    check(saved(fox) == ['open', 'ka', ''] and blocked(fox) == ['ad'], f'the language is saved, the list isn’t, and it still blocks: {saved(fox)}')
    publish(fox)
    press(fox, '.go')
    check(settled(fox) == 'done' and saved(fox)[0] == 'done' and 'German' in saved(fox)[2], f'Try again gets everything: {state(fox)} {saved(fox)}')
    found = fox.page('setup', "return [document.getElementById('setup').hidden,document.activeElement.tagName,document.getElementById('ready').innerText.length>20]")
    check(found == [True, 'H2', True], f'then it says “All set”, also to a screen reader: {found}')
    found = blocked(fox)
    check(found == ['ad', 'German', *NAMES], f'and the newest copies of all lists are in use: {found}')
    # Not a second time: at the next start, and after another install over it.
    before = len(opened(fox))
    fox.restart()
    time.sleep(1)
    check(len(opened(fox)) <= before, f'the next start of the browser doesn’t open it again: {opened(fox)}')
# Done, and then the browser or only the page closes during the download. While
# a list is on its way Fari Guard refuses plain http in its background page, so
# that can't be asked anything until the download is over.
with start() as fox:
    ready(fox)
    publish(fox)
    german, over = fox.pages[GERMAN], Event()
    fox.pages[GERMAN] = lambda request: over.wait(20) and german
    press(fox, '[value=German]', '.go')
    fox.until(lambda: 'https://' + GERMAN in fox.hits)
    fox.restart()
    over.set()
    # The language can be saved, as when a download fails. The list isn't.
    found = saved(fox)
    check(found in (['open', '', ''], ['open', 'en', '']) and blocked(fox) == ['ad'], f'a browser that closes during the download leaves nothing half saved, and it still blocks: {found}')
    over.clear()
    name = fox.open('setup.html', False)
    fox.until(lambda: fox.page(name, 'return !document.body.hidden'))
    fox.hits.clear()
    fox.page(name, "document.querySelector('[value=German]').click();document.querySelector('.go').click()")
    fox.until(lambda: 'https://' + GERMAN in fox.hits)
    fox.page(name, 'setTimeout(async()=>browser.tabs.remove((await browser.tabs.getCurrent()).id),50)')
    time.sleep(1)
    over.set()
    time.sleep(2)
    found = fox.until(lambda: saved(fox)[0] == 'done', 20) and saved(fox)
    check(found and found[1] == 'en' and 'German' in found[2] and blocked(fox) == ['ad', 'German', *NAMES], f'when the page is closed during the download, everything that was chosen is still saved: {found}')
for languages, code in (('de-AT,de', 'de'), ('pt-PT', 'pt-BR'), ('zh-Hant-HK', 'zh-TW'), ('sv-SE', 'en')):
    with start(languages) as fox:
        ready(fox)
        found = fox.page('setup', "return [document.documentElement.lang,document.getElementById('language').value]")
        check(found == [code, code], f'a browser in {languages} gets {code}: {found}')
        if code != 'en':
            continue
        # What a website can do with the page's address, if it ever knew it.
        address = fox.page('setup', 'return location.href')
        fox.pages['probe.test/'] = f'''<title>x</title><script>window.got=[];const done=x=>got.push(x);
          const f=document.createElement('iframe');f.src='{address}';document.documentElement.append(f);
          fetch('{address}').then(()=>done('fetched'),()=>done('no fetch'));
          const i=new Image();i.onload=()=>done('picture');i.onerror=()=>done('no picture');i.src='{address.replace('setup.html', 'shield.svg')}';
          const s=document.createElement('link');s.rel='stylesheet';s.onload=()=>done('style');s.onerror=()=>done('no style');s.href='{address.replace('.html', '.css')}';document.documentElement.append(s);
          try {{const w=open('{address}');done(w?'opened':'no window');}} catch {{done('no window');}}</script>'''
        known = len(fox.known)
        fox.driver.get('http://probe.test/')
        fox.until(lambda: len(fox.driver.execute_script('return got')) == 4, 5)
        time.sleep(.5)
        found = sorted(fox.driver.execute_script('return got'))
        check(found == ['no fetch', 'no picture', 'no style', 'no window'] and len(fox.known) == known and len(opened(fox)) == 1, f'a website can’t open, frame, read or detect it: {found} {fox.known[known:]}')
        # Fits a laptop without scrolling, and a phone.
        fox.driver.set_window_size(1280, 805)
        bad = fox.page('setup', 'const view=window,low=innerHeight<=720 && innerWidth>1000;' + FIT + '', timeout=60)
        size = fox.page('setup', 'return [innerWidth,innerHeight]')
        check(not bad, f'every language and state fits a window of {size[0]} × {size[1]}' + ''.join('\n     ' + b for b in bad[:12]))
        for width, letters in ((360, ''), (320, ''), (320, WIDE)):
            bad = fox.page('setup', f'''const frame=document.createElement('iframe');frame.style.cssText='position:fixed;inset:0 auto auto 0;border:0;height:740px;width:{width}px;z-index:9';frame.src='setup.html';document.body.append(frame);
              await new Promise(done=>frame.onload=done);const view=frame.contentWindow, low=false;for(let i=0;i<100 && view.document.body.hidden;i++) await new Promise(done=>setTimeout(done,20));
              const show=view.eval('show');try {{''' + letters + FIT + '} finally {frame.remove();}', timeout=60)
            check(not bad, f'and a phone {width} px wide' + (', also with wide letters' if letters else '') + ''.join('\n     ' + b for b in bad[:12]))
# Everyone else: an install over saved settings, as after an update.
with start('ka', storage={'config': {'autoDefault': True, 'fonts': True}}) as fox:
    time.sleep(1)
    check(opened(fox) == [], 'someone with saved settings never sees it')
    fox.background("await browser.tabs.create({url:browser.runtime.getURL('setup.html'),active:false})")
    check(fox.until(lambda: any(name.startswith('settings') for name in fox.known)), 'and its address leads to Settings')
    found = fox.background("return (await browser.storage.local.get()).setup||null")
    check(found is None, 'with nothing changed')
finish()
