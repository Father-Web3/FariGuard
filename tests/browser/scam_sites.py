"""Which sites Fari List puts the warning page on, in a real Firefox: the scam
sites it names, but no whole ending like com.ge and no very well-known site.
And an exception in My filters opens a site it warns about."""
from pathlib import Path
import sys
import time

from kit import Fox, check, finish
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'shared'))
from copies import LISTS, copy

BROAD = {'google.com': 'www.google.com', 'gov.ge': 'my.gov.ge', 'com.ge': 'a-shop.com.ge',
         'www.tbcbank.ge': 'www.tbcbank.ge', 'accounts.google.com': 'accounts.google.com'}
SITES = [*BROAD.values(), 'gov.ge', 'adjarabet.top', 'login.adjarabet.top', 'gpost-ge.ink', 'www.roblox.com.ge', 'klubik.ge', 'trustwallet-verify1.klubik.ge']
FILES = {'script': '<script src="https://%s/app.js"></script>', 'image': '<img src="https://%s/logo.png">', 'frame': '<iframe src="https://%s/widget"></iframe>'}
PATHS = {'script': '/app.js', 'image': '/logo.png', 'frame': '/widget'}


def news(hosts):
    return '<h1>News</h1>' + ''.join(html % host for host in hosts for html in FILES.values())


PAGES = {'news.test/': news(BROAD.values()), 'blog.test/': news(['gpost-ge.ink']), **{f'{host}/': f'<h1>{host}</h1>' for host in SITES}}


def visit(fox, host):
    """Opens a site in a new tab. True when it opens, False for the warning."""
    shown = fox.background(f"""const id=(await browser.tabs.create({{url:'https://{host}/',active:false}})).id;let tab;
      for(let i=0;i<200;i++) {{await new Promise(done=>setTimeout(done,50));tab=await browser.tabs.get(id);if(tab.status==='complete' && tab.url && tab.url!=='about:blank') break;}}
      await browser.tabs.remove(id);return tab.url;""")
    return True if shown == f'https://{host}/' else False if '/blocked.html#' in shown else shown


def files(fox, page, host):
    """What of this host's files a page can't load."""
    fox.hits.clear()
    fox.driver.get(f'http://{page}/')
    return [kind for kind, path in PATHS.items() if f'https://{host}{path}' not in fox.hits]


def update(fox):
    """Presses Update for Fari List in Settings."""
    return fox.page('settings', """const said=document.getElementById('status'), wait=ms=>new Promise(done=>setTimeout(done,ms));
      for(let i=0;i<200 && !document.querySelector('[data-list=Georgian] button');i++) await wait(50);
      [...document.querySelectorAll('[data-list=Georgian] button')].find(b=>b.textContent==='Update').click();
      for(let i=0;i<300 && (!said.textContent || said.textContent.endsWith('…'));i++) await wait(50);
      return said.textContent;""")


def exceptions(fox, text):
    """Types these filters in My filters and applies them."""
    return fox.page('settings', f"""const said=document.getElementById('status');said.textContent='';
      document.getElementById('customRules').value={text!r};document.getElementById('saveRules').click();
      for(let i=0;i<300 && !said.textContent;i++) await new Promise(done=>setTimeout(done,50));
      return said.textContent;""")


def anyway(fox, host):
    """Continue anyway on the warning page. Whether the site opens."""
    before = len(fox.known)
    fox.background(f"window.shown=(await browser.tabs.create({{url:'https://{host}/'}})).id")
    fox.until(lambda: len(fox.known) > before, 10)
    # A click in the first moment, meant for what was there before, does nothing.
    press = "setTimeout(()=>document.getElementById('continue').click(),50)"
    fox.page(fox.known[-1], f"dispatchEvent(new Event('focus'));{press}")
    time.sleep(.4)
    address = lambda: fox.background('return (await browser.tabs.get(window.shown)).url')
    if '/blocked.html#' not in address():
        return False
    time.sleep(.4)
    fox.page(fox.known[-1], press)
    return fox.until(lambda: address() == f'https://{host}/', 10)


with Fox(PAGES) as fox:
    print('Firefox', fox.version)
    fox.open('settings.html#lists', active=False)
    fox.pages[LISTS['Georgian'][1]] = copy(fox.package, 'Georgian', 'today') + ''.join(f'||{h}^$document\n' for h in BROAD)
    print('Settings says:', update(fox))
    opened = {host: visit(fox, host) for host in [*BROAD.values(), 'gov.ge']}
    check(opened['www.google.com'] is True, 'www.google.com opens when Fari List has ||google.com^$document')
    check(opened['my.gov.ge'] is True and opened['gov.ge'] is True, 'gov.ge and my.gov.ge open when it has ||gov.ge^$document')
    check(opened['a-shop.com.ge'] is True, 'a-shop.com.ge opens when it has ||com.ge^$document')
    check(opened['www.tbcbank.ge'] is True and opened['accounts.google.com'] is True, 'www.tbcbank.ge and accounts.google.com open when it has a line for each')
    missing = {host: kinds for host in BROAD.values() if (kinds := files(fox, 'news.test', host))}
    check(not missing, 'their files load on other pages' + (f' (missing: {missing})' if missing else ''))

    print('Settings says:', exceptions(fox, '@@||adjarabet.top^$document\n@@||gpost-ge.ink^'))
    check(visit(fox, 'adjarabet.top') is True, '@@||adjarabet.top^$document in My filters opens a site Fari List warns about')
    missing = files(fox, 'blog.test', 'gpost-ge.ink')
    check(not missing, '@@||gpost-ge.ink^ in My filters lets its files load on other pages' + (f' (missing: {missing})' if missing else ''))

    # What must stay as it is.
    exceptions(fox, '')
    warned = ['adjarabet.top', 'login.adjarabet.top', 'gpost-ge.ink', 'www.roblox.com.ge', 'trustwallet-verify1.klubik.ge']
    check([h for h in warned if visit(fox, h) is False] == warned, 'the scam sites Fari List names get the warning page')
    check(files(fox, 'blog.test', 'gpost-ge.ink') == list(PATHS), 'and their files are blocked on other pages')
    check(visit(fox, 'klubik.ge') is True, 'the site that one of them is a part of opens')
    check(anyway(fox, 'adjarabet.top'), 'Continue anyway opens a scam site')
finish()
