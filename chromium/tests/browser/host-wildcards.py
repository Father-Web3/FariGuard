"""Filters with a * right after the host, ||site.com*/file, as the built-in
lists have them: EasyList lets the connatix.com player through on some sites,
EasyPrivacy blocks scripts on any cloudfront.net address. The * stands for
anything, so they reach every folder. tests/browser/host-wildcards.py asks for the same in Firefox."""
import time

from playwright.sync_api import TimeoutError

from kit import Chrome, check, finish

PLAYER = '/connatix.player.js'
# The page, what it asks for, and whether it may load.
CASES = [
    ('pagesix.com', 'cd.connatix.com' + PLAYER, True),
    ('pagesix.com', 'cds.connatix.com/p/604218' + PLAYER, True),
    ('www.tvinsider.com', 'cd.connatix.com' + PLAYER, True),
    ('www.tvinsider.com', 'cds.connatix.com/p/604218' + PLAYER, True),
    ('pagesix.com', 'cds.connatix.com/p/604218/ad.js', False),
    ('news.test', 'cds.connatix.com/p/604218' + PLAYER, False),
    ('news.test', 'd1x7.cloudfront.net/sp.js', False),
    ('news.test', 'd1x7.cloudfront.net/v2/sp.js', False),
    ('news.test', 'd1x7.cloudfront.net/lib/v2/trk.js?x=1', False),
    ('news.test', 'd1x7.cloudfront.net/v2/sp.js?x=1', True),
    ('news.test', 'd1x7.cloudfront.net/v2/app.js', True),
    # ||umami.*/script.js| and ||minero-proxy-*.sh^, other places for the *.
    ('news.test', 'umami.shop.test/stats/script.js', False),
    ('news.test', 'myumami.shop.test/stats/script.js', True),
    ('news.test', 'minero-proxy-01.now.sh/x.js', False)]
POPUPS = {'casinobet.com/land/?a=1&click_id=5': False, 'casinobet.com/land/?a=1': True}
LOAD = '''address=>new Promise(done=>{const s=document.createElement('script');
  s.onload=()=>done(true);s.onerror=()=>done(false);s.src='https://'+address;document.head.append(s);})'''

with Chrome({**{page + '/': '<!doctype html><title>News</title><p>News</p>' for page, _, _ in CASES},
             **{address.split('?')[0]: ('text/javascript', ';') for _, address, _ in CASES}, 'casinobet.com/land/': '<title>Opened</title>'}) as chrome:
    for page, address, loads in CASES:
        tab = chrome.tab(f'https://{page}/')
        check(tab.evaluate(LOAD, address) == loads, f'{address} on {page} {"loads" if loads else "is blocked"}')
        tab.close()
    chrome.ask('self.opened=0;chrome.webNavigation.onCreatedNavigationTarget.addListener(()=>opened++);')
    for count, (address, stays) in enumerate(POPUPS.items(), 1):
        opener = chrome.tab('https://news.test/')
        opener.evaluate('address=>{document.body.innerHTML=`<a id="open" href="https://${address}" target="_blank">Open</a>`;}', address)
        # Chrome doesn't always answer a click whose pop-up closed at once.
        try:
            opener.click('#open', timeout=3000)
        except TimeoutError:
            pass
        chrome.until(lambda: chrome.ask('return opened') >= count)
        time.sleep(1)
        left = chrome.ask('''const tabs=await chrome.tabs.query({url:'https://casinobet.com/*'});
          await chrome.tabs.remove(tabs.map(t=>t.id));return tabs.length;''')
        opened = chrome.ask('return opened') == count
        check(opened and (left > 0) == stays, f'the pop-up {address} {"stays open" if stays else "is stopped"}')
finish()
