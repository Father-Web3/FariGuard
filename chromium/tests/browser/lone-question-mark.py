"""An address can end in a lone ? or #. A filter sees it as it was asked for.
tests/browser/lone-question-mark.py asks for the same in Firefox."""
import time

from playwright.sync_api import TimeoutError

from kit import Chrome, check, finish

FILTERS = ['||lone.test/asks.js?', '||lone.test/ends.js|', '||lone.test/both.js?|', '||lone.test/apart.js^|', '||lone.test/ok/', '@@||lone.test/ok/ends.js|',
           '||pop.test/asks?$popup', '||pop.test/ends|$popup']
# What a page asks for, and whether it may load.
ADDRESSES = {'/asks.js': True, '/asks.js?v=1': False, '/asks.js?': False, '/asks.js??': False, '/asks.js?#top': False,
             '/ends.js': False, '/ends.js?v=1': True, '/ends.js?': True, '/ends.js#': True, '/ends.js#top': True,
             '/both.js': True, '/both.js?': False, '/both.js??': True, '/apart.js': False, '/apart.js?': False,
             '/ok/ends.js': True, '/ok/ends.js?': False}
# Chrome's rules can't close a tab, so the worker reads these filters itself.
POPUPS = {'/other': True, '/asks?v=1': False, '/asks?': False, '/ends': False, '/ends?': True}
LOAD = '''async addresses=>{const ran=[];
  for(const address of addresses) await new Promise(next=>{
    const s=document.createElement('script');s.onload=()=>{ran.push(address);next();};s.onerror=next;s.src='https://cdn.lone.test'+address;document.head.append(s);
  });return ran;}'''

with Chrome({'news.test/': '<!doctype html><title>News</title><p>News</p>', **{'cdn.lone.test' + a.split('?')[0].split('#')[0]: ('text/javascript', ';') for a in ADDRESSES},
             **{'pop.test' + a.split('?')[0]: '<title>Opened</title>' for a in POPUPS}}) as chrome:
    chrome.send({'action': 'rules', 'custom': '\n'.join(FILTERS)})
    page = chrome.tab('https://news.test/')
    ran = page.evaluate(LOAD, list(ADDRESSES))
    for address, loads in ADDRESSES.items():
        check((address in ran) == loads, f'https://cdn.lone.test{address} is {"let through" if loads else "blocked"}')
    chrome.ask('self.opened=0;chrome.webNavigation.onCreatedNavigationTarget.addListener(()=>opened++);')
    for count, (address, stays) in enumerate(POPUPS.items(), 1):
        opener = chrome.tab('https://news.test/')
        opener.evaluate('address=>{document.body.innerHTML=`<a id="open" href="https://pop.test${address}" target="_blank">Open</a>`;}', address)
        # Chrome doesn't always answer a click whose pop-up closed at once.
        try:
            opener.click('#open', timeout=3000)
        except TimeoutError:
            pass
        chrome.until(lambda: chrome.ask('return opened') >= count)
        time.sleep(1)
        left = chrome.ask('''const tabs=await chrome.tabs.query({url:'https://pop.test/*'});
          await chrome.tabs.remove(tabs.map(t=>t.id));return tabs.length;''')
        opened = chrome.ask('return opened') == count
        check(opened and (left > 0) == stays, f'the pop-up https://pop.test{address} {"stays open" if stays else "is stopped"}')
finish()
