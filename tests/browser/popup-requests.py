"""A pop-up that goes straight to an ad site closes before the site is asked.

Firefox reports the new tab, and asks about its first request. Whenever the
report comes first, the site must not be asked. How often that is, is up to
Firefox, so the counts are notes. Then Firefox takes 200 ms to answer about a
tab, as a busy computer may.
"""
import time

from selenium.webdriver.common.keys import Keys
from selenium.webdriver.common.action_chains import ActionChains

from kit import Fox, check, finish

TRIES, AD = 24, 'https://popads.net/'
PAGE = f'''<!doctype html><title>News</title><button id=open onclick="window.open('{AD}')">open</button>
<button id=other onclick="window.open('{AD}'+Math.random())">other</button> <button id=noopener onclick="window.open('{AD}','_blank','noopener')">noopener</button>
<button id=window onclick="window.open('{AD}','_blank','width=400,height=300')">window</button>
<a id=link href="{AD}" target=_blank>link</a> <a id=shift href="{AD}">shift</a>'''
SLOW = '''{const get=browser.tabs.get.bind(browser.tabs);window.slow=0;
browser.tabs.get=async id=>{if(slow) await new Promise(done=>setTimeout(done,slow));return get(id);};
window.opened=0;window.gone=0;window.first='';browser.webNavigation.onCreatedNavigationTarget.addListener(()=>{opened++;first=first||'report';});
browser.webRequest.onBeforeRequest.addListener(()=>{first=first||'request';},{urls:['https://popads.net/*'],types:['main_frame']});browser.tabs.onRemoved.addListener(()=>{gone++;});}
'''

# Firefox 140 with a single process, as the kit starts it, doesn't report a tab
# opened with noopener. People have the normal setting, so this test uses it.
PREFS = {'fission.autostart': True, 'dom.ipc.processPrelaunch.enabled': True}

with Fox({'news.test/': PAGE, 'popads.net/*': '<!doctype html><title>Ad</title>ad'}, change=lambda name, text: SLOW + text if name == 'stand-ins.js' else text, prefs=PREFS) as fox:
    print('Firefox', fox.version, flush=True)
    driver = fox.driver
    driver.get('https://news.test/')
    page = driver.current_window_handle

    def tries(way, count):
        """How many asked the ad site, how many of those after the report, and
        how many stayed open."""
        asked = late = left = 0
        for _ in range(count):
            fox.hits.clear()
            fox.background('opened=gone=0;first=""')
            element = driver.find_element('id', way)
            if way == 'shift':
                ActionChains(driver).key_down(Keys.SHIFT).click(element).key_up(Keys.SHIFT).perform()
            else:
                element.click()
            left += not fox.until(lambda: fox.background('return opened===1 && gone===1'), 10)
            time.sleep(.1)
            if any(h.startswith(AD) for h in fox.hits):
                asked += 1
                late += fox.background('return first') == 'report'
            driver.switch_to.window(page)
        return asked, late, left

    for way, words in {'open': 'window.open', 'other': 'window.open, another address each time', 'noopener': 'window.open, noopener', 'link': 'a link', 'window': 'a window of its own', 'shift': 'a click with Shift'}.items():
        asked, late, left = tries(way, TRIES)
        check(not late, f'the ad site isn’t asked once Firefox reported the tab: {words}')
        print(f'NOTE asked in {asked} of {TRIES} tries: {words}', flush=True)
        check(not left, f'and every one closes: {words}')
    fox.background('slow=200')
    asked, late, left = tries('open', 6)
    check(not late, 'the ad site isn’t asked while the browser is busy')
    print(f'NOTE asked in {asked} of 6 tries while busy', flush=True)
    check(not left, 'and every one closes then too')
finish()
