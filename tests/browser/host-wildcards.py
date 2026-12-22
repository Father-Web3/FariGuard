"""Filters with a * right after the host, ||site.com*/file, as the built-in
lists have them: EasyList lets the connatix.com player through on some sites,
EasyPrivacy blocks scripts on any cloudfront.net address. The * stands for
anything, so they reach every folder. chromium/tests/browser/host-wildcards.py asks for the same in
Chrome."""
import time

from kit import Fox, check, finish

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
LOAD = '''const [address,done]=arguments, s=document.createElement('script');
  s.onload=()=>done(true);s.onerror=()=>done(false);s.src='https://'+address;document.head.append(s);'''

with Fox({**{page + '/': '<!doctype html><title>News</title><p>News</p>' for page, _, _ in CASES},
          **{address.split('?')[0]: ('text/javascript', ';') for _, address, _ in CASES}, 'casinobet.com/land/': '<title>Opened</title>'}) as fox:
    fox.until(lambda: fox.background('return !!(await browser.storage.local.get("prepared")).prepared'), 20)
    for page, address, loads in CASES:
        fox.driver.get(f'https://{page}/')
        check(fox.driver.execute_async_script(LOAD, address) == loads, f'{address} on {page} {"loads" if loads else "is blocked"}')
    fox.driver.get('https://news.test/')
    for address, stays in POPUPS.items():
        fox.driver.execute_script(f'document.body.innerHTML=`<a id="open" href="https://{address}" target="_blank" rel="opener">Open</a>`')
        fox.driver.find_element('id', 'open').click()
        time.sleep(1)
        left = fox.background('''const tabs=await browser.tabs.query({url:'https://casinobet.com/*'});
          await browser.tabs.remove(tabs.map(t=>t.id));return tabs.length;''')
        check((left > 0) == stays, f'the pop-up {address} {"stays open" if stays else "is stopped"}')
finish()
