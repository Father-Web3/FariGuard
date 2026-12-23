"""Which sites Fari List puts the warning page on, in a real Chrome: the scam
sites it names, but no whole ending like com.ge and no very well-known site.
And an exception in My filters opens a site it warns about."""
from pathlib import Path
import sys

from kit import Chrome, check, finish
sys.path.insert(0, str(Path(__file__).resolve().parents[3] / 'tests' / 'shared'))
from copies import LISTS, copy

BROAD = {'google.com': 'www.google.com', 'gov.ge': 'my.gov.ge', 'com.ge': 'a-shop.com.ge',
         'www.tbcbank.ge': 'www.tbcbank.ge', 'accounts.google.com': 'accounts.google.com'}
SITES = [*BROAD.values(), 'gov.ge', 'adjarabet.top', 'login.adjarabet.top', 'gpost-ge.ink', 'www.roblox.com.ge', 'klubik.ge', 'trustwallet-verify1.klubik.ge']
FILES = {'script': '<script src="https://%s/app.js"></script>', 'image': '<img src="https://%s/logo.png">', 'frame': '<iframe src="https://%s/widget"></iframe>'}
PATHS = {'script': '/app.js', 'image': '/logo.png', 'frame': '/widget'}


def news(hosts):
    return '<h1>News</h1>' + ''.join(html % host for host in hosts for html in FILES.values())


PAGES = {'news.test/': news(BROAD.values()), 'blog.test/': news(['gpost-ge.ink']), **{f'{host}/': f'<h1>{host}</h1>' for host in SITES}}


def visit(chrome, host):
    """Opens a site in a new tab. True when it opens, False for the warning."""
    page = chrome.context.new_page()
    try:
        page.goto(f'https://{host}/')
        page.wait_for_load_state()
        return True if page.url == f'https://{host}/' else False if '/blocked.html#' in page.url else page.url
    finally:
        page.close()


def files(chrome, page, host):
    """What of this host's files a page can't load."""
    chrome.hits.clear()
    chrome.news.goto(f'http://{page}/')
    return [kind for kind, path in PATHS.items() if f'https://{host}{path}' not in chrome.hits]


def update(chrome):
    """Presses Update for Fari List in Settings."""
    chrome.settings.wait_for_selector('[data-list=Georgian] button', state='attached')
    return chrome.settings.evaluate("""async()=>{const said=document.getElementById('status'), wait=ms=>new Promise(done=>setTimeout(done,ms));
      [...document.querySelectorAll('[data-list=Georgian] button')].find(b=>b.textContent==='Update').click();
      for(let i=0;i<300 && (!said.textContent || said.textContent.endsWith('…'));i++) await wait(50);
      return said.textContent;}""")


def exceptions(chrome, text):
    """Types these filters in My filters and applies them."""
    return chrome.settings.evaluate("""async text=>{const said=document.getElementById('status');said.textContent='';
      document.getElementById('customRules').value=text;document.getElementById('saveRules').click();
      for(let i=0;i<300 && !said.textContent;i++) await new Promise(done=>setTimeout(done,50));
      return said.textContent;}""", text)


def anyway(chrome, host):
    """Continue anyway on the warning page. Whether the site opens."""
    page = chrome.tab(f'https://{host}/')
    page.wait_for_timeout(700)  # it does nothing in the first moment
    page.click('#continue')
    return chrome.until(lambda: page.wait_for_timeout(50) or page.url == f'https://{host}/', 10)


with Chrome(PAGES) as chrome:
    print('Chrome', chrome.version)
    chrome.news, chrome.settings = chrome.context.new_page(), chrome.open('settings.html#lists')
    chrome.pages[LISTS['Georgian'][1]] = copy(chrome.package, 'Georgian', 'today') + ''.join(f'||{h}^$document\n' for h in BROAD)
    print('Settings says:', update(chrome))
    opened = {host: visit(chrome, host) for host in [*BROAD.values(), 'gov.ge']}
    check(opened['www.google.com'] is True, 'www.google.com opens when Fari List has ||google.com^$document')
    check(opened['my.gov.ge'] is True and opened['gov.ge'] is True, 'gov.ge and my.gov.ge open when it has ||gov.ge^$document')
    check(opened['a-shop.com.ge'] is True, 'a-shop.com.ge opens when it has ||com.ge^$document')
    check(opened['www.tbcbank.ge'] is True and opened['accounts.google.com'] is True, 'www.tbcbank.ge and accounts.google.com open when it has a line for each')
    missing = {host: kinds for host in BROAD.values() if (kinds := files(chrome, 'news.test', host))}
    check(not missing, 'their files load on other pages' + (f' (missing: {missing})' if missing else ''))

    print('Settings says:', exceptions(chrome, '@@||adjarabet.top^$document\n@@||gpost-ge.ink^'))
    check(visit(chrome, 'adjarabet.top') is True, '@@||adjarabet.top^$document in My filters opens a site Fari List warns about')
    missing = files(chrome, 'blog.test', 'gpost-ge.ink')
    check(not missing, '@@||gpost-ge.ink^ in My filters lets its files load on other pages' + (f' (missing: {missing})' if missing else ''))

    # What must stay as it is.
    exceptions(chrome, '')
    warned = ['adjarabet.top', 'login.adjarabet.top', 'gpost-ge.ink', 'www.roblox.com.ge', 'trustwallet-verify1.klubik.ge']
    check([h for h in warned if visit(chrome, h) is False] == warned, 'the scam sites Fari List names get the warning page')
    check(files(chrome, 'blog.test', 'gpost-ge.ink') == list(PATHS), 'and their files are blocked on other pages')
    check(visit(chrome, 'klubik.ge') is True, 'the site that one of them is a part of opens')
    check(anyway(chrome, 'adjarabet.top'), 'Continue anyway opens a scam site')
finish()
