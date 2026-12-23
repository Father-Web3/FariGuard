"""Every list can go back to the copy it had before its last update."""
from pathlib import Path
import sys

from kit import Fox, check, finish
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'shared'))
from earlier_copies import NAMES, LISTS, PAGE, WAIT, copy, judge, update_button

LIMIT = '''const area=browser.storage.local;globalThis.realSet??=area.set.bind(area);
area.set=LIMIT?async data=>{if(JSON.stringify({...await area.get(),...data}).length>LIMIT) throw Error('QuotaExceededError: storage.local API call exceeded its quota limitations.');return realSet(data);}:realSet;'''

with Fox({'news.test/': PAGE}) as fox:
    page = fox.open('settings.html#lists', active=False)
    fox.until(lambda: fox.page(page, "return document.querySelectorAll('[data-list]').length"), 20)

    def asked():
        fox.hits.clear()
        fox.driver.get('http://news.test/')
        return list(fox.hits)

    def daily():
        fox.hits.clear()
        fox.background("browser.alarms.create('list',{when:Date.now()+100,periodInMinutes:1440})")
        fox.until(lambda: all('https://' + LISTS[n][1] in fox.hits for n in NAMES), 20)
        fox.until(lambda: fox.page(page, "return !(await browser.runtime.sendMessage({action:'rules',custom:'',was:''})).error"), 20, 0.3)

    judge(check, fox.package, lambda js: fox.page(page, js, timeout=40), asked, daily, fox.pages, lambda: fox.background('return await browser.storage.local.get()'),
          lambda n: fox.background(LIMIT.replace('LIMIT', str(n), 1).replace('>LIMIT', f'>{n}')), fox.restart)

# Storage that is really full: Firefox gives an extension about a tenth of the
# disk, and here far less. Room is made in small steps until an update fits.
FILL = '''let n=0;for(;;n++) {let s='';for(let k=0;k<22;k++) s+=String.fromCharCode(...crypto.getRandomValues(new Uint8Array(50000)).map(c=>33+c%94));
  try {await browser.storage.local.set({['fill'+n]:s});} catch(e) {return [n,e.message];}}'''
with Fox({'news.test/': PAGE}, prefs={'dom.quotaManager.temporaryStorage.fixedLimit': 40960}) as fox:
    page = fox.open('settings.html#lists', active=False)
    fox.until(lambda: fox.page(page, "return document.querySelectorAll('[data-list]').length"), 20)
    fox.until(lambda: fox.background("return !!(await browser.storage.local.get('prepared')).prepared"), 20)
    fox.pages[LISTS['EasyList'][1]] = copy(fox.package, 'EasyList', 'a')
    full, why = fox.background(FILL, timeout=60)
    check('quota' in why.lower(), f'set up: storage is full after {full} pieces: "{why}"')
    tries, kept = [], None
    while full and (not tries or 'couldn’t save' in tries[-1]):
        tries.append(fox.page(page, WAIT % update_button('EasyList'), timeout=40)[0])
        kept = fox.background("return await browser.storage.local.get(['filters','checks','earlier:EasyList'])")
        if 'couldn’t save' in tries[-1]:
            assert 'filters' not in kept, 'something was saved although it said it wasn’t'
        full -= 1
        fox.background(f"await browser.storage.local.remove('fill{full}')")
    check(len(tries) > 1 and 'up to date' in tries[-1], f'in a full storage an update says that it isn’t saved, until there is room: {len(tries)} tries, "{tries[0]}"')
    check('EasyList' in kept['filters']['lists'] and 'earlier:EasyList' not in kept and not kept['checks']['earlier'], 'the update comes before the copy to go back to')
finish()
