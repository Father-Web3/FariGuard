"""Every list can go back to the copy it had before its last update."""
from pathlib import Path
import sys

from kit import Chrome, check, finish
sys.path.insert(0, str(Path(__file__).resolve().parents[3] / 'tests' / 'shared'))
from earlier_copies import NAMES, LISTS, PAGE, judge

LIMIT = '''const area=chrome.storage.local;globalThis.realSet??=area.set.bind(area);
area.set=LIMIT?async data=>{if(JSON.stringify({...await area.get(),...data}).length>LIMIT) throw Error('Resource::kQuotaBytes quota exceeded');return realSet(data);}:realSet;'''

with Chrome({'news.test/': PAGE}) as chrome:
    news, page = chrome.tab('http://news.test/'), chrome.open('settings.html#lists')
    page.wait_for_selector('[data-list=Georgian] button', state='attached')

    def asked():
        chrome.hits.clear()
        news.goto('http://news.test/')
        return list(chrome.hits)

    def daily():
        chrome.hits.clear()
        chrome.ask("await chrome.alarms.create('list',{when:Date.now()+100,periodInMinutes:1440})")
        chrome.until(lambda: all('https://' + LISTS[n][1] in chrome.hits for n in NAMES), 40)
        chrome.until(lambda: not chrome.send({'action': 'rules', 'custom': '', 'was': ''}).get('error'), 30, 0.3)

    judge(check, chrome.package, lambda js: page.evaluate('async()=>{%s}' % js), asked, daily, chrome.pages, lambda: chrome.ask('return await chrome.storage.local.get()'),
          lambda n: chrome.worker(LIMIT.replace('LIMIT', str(n), 1).replace('>LIMIT', f'>{n}')), chrome.sleep_worker)
finish()
