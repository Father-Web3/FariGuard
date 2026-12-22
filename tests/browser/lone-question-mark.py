"""An address can end in a lone ? or #. A filter sees it as it was asked for, as
in Chrome: chromium/tests/browser/lone-question-mark.py asks for the same."""
import json
import time

from kit import Fox, check, finish

FILTERS = ['||lone.test/asks.js?', '||lone.test/ends.js|', '||lone.test/both.js?|', '||lone.test/apart.js^|', '||lone.test/ok/', '@@||lone.test/ok/ends.js|',
           '||pop.test/asks?$popup', '||pop.test/ends|$popup']
# What a page asks for, and whether it may load.
ADDRESSES = {'/asks.js': True, '/asks.js?v=1': False, '/asks.js?': False, '/asks.js??': False, '/asks.js?#top': False,
             '/ends.js': False, '/ends.js?v=1': True, '/ends.js?': True, '/ends.js#': True, '/ends.js#top': True,
             '/both.js': True, '/both.js?': False, '/both.js??': True, '/apart.js': False, '/apart.js?': False,
             '/ok/ends.js': True, '/ok/ends.js?': False}
POPUPS = {'/other': True, '/asks?v=1': False, '/asks?': False, '/ends': False, '/ends?': True}
LOAD = '''const done=arguments[arguments.length-1], ran=[];
  (async()=>{for(const address of arguments[0]) await new Promise(next=>{
    const s=document.createElement('script');s.onload=()=>{ran.push(address);next();};s.onerror=next;s.src='https://cdn.lone.test'+address;document.head.append(s);
  });done(ran);})();'''

with Fox({'news.test/': '<!doctype html><title>News</title><p>News</p>', **{'cdn.lone.test' + a.split('?')[0].split('#')[0]: ('text/javascript', ';') for a in ADDRESSES},
          **{'pop.test' + a.split('?')[0]: '<title>Opened</title>' for a in POPUPS}}) as fox:
    page = fox.open('settings.html')
    fox.page(page, f'return await browser.runtime.sendMessage({json.dumps({"action": "rules", "custom": chr(10).join(FILTERS)})})')
    fox.driver.get('https://news.test/')
    ran = fox.driver.execute_async_script(LOAD, list(ADDRESSES))
    for address, loads in ADDRESSES.items():
        check((address in ran) == loads, f'https://cdn.lone.test{address} is {"let through" if loads else "blocked"}')
    for address, stays in POPUPS.items():
        fox.driver.execute_script(f'document.body.innerHTML=`<a id="open" href="https://pop.test{address}" target="_blank" rel="opener">Open</a>`')
        fox.driver.find_element('id', 'open').click()
        time.sleep(1)
        left = fox.background('''const tabs=await browser.tabs.query({url:'https://pop.test/*'});
          await browser.tabs.remove(tabs.map(t=>t.id));return tabs.length;''')
        check((left > 0) == stays, f'the pop-up https://pop.test{address} {"stays open" if stays else "is stopped"}')
finish()
