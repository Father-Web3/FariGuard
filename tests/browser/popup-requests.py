"""A pop-up that goes straight to an ad site closes before the site is asked.

It is a race between closing the tab and the request, so each way to open one
gets 24 tries. Firefox asks sooner for an address it has seen before, so they
use the same one. Then Firefox takes 200 ms to answer about a tab, as a busy
computer may, and the request always wins.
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
window.opened=0;window.gone=0;browser.webNavigation.onCreatedNavigationTarget.addListener(()=>{opened++;});browser.tabs.onRemoved.addListener(()=>{gone++;});}
'''

with Fox({'news.test/': PAGE, 'popads.net/*': '<!doctype html><title>Ad</title>ad'}, change=lambda name, text: SLOW + text if name == 'stand-ins.js' else text) as fox:
    print('Firefox', fox.version, flush=True)
    driver = fox.driver
    driver.get('https://news.test/')
    page = driver.current_window_handle

    def tries(way, count):
        """How many of them asked the ad site, and how many stayed open."""
        asked = left = 0
        for _ in range(count):
            fox.hits.clear()
            fox.background('opened=gone=0')
            element = driver.find_element('id', way)
            if way == 'shift':
                ActionChains(driver).key_down(Keys.SHIFT).click(element).key_up(Keys.SHIFT).perform()
            else:
                element.click()
            left += not fox.until(lambda: fox.background('return opened===1 && gone===1'), 3)
            time.sleep(.1)
            asked += any(h.startswith(AD) for h in fox.hits)
            driver.switch_to.window(page)
        return asked, left

    for way, words in {'open': 'window.open', 'other': 'window.open, another address each time', 'noopener': 'window.open, noopener', 'link': 'a link', 'window': 'a window of its own', 'shift': 'a click with Shift'}.items():
        asked, left = tries(way, TRIES)
        check(not asked, f'the ad site isn’t asked: {words} (asked in {asked} of {TRIES} tries)')
        check(not left, f'and every one closes: {words}')
    fox.background('slow=200')
    asked, left = tries('open', 6)
    check(not asked, f'the ad site isn’t asked while the browser is busy (asked in {asked} of 6 tries)')
    check(not left, 'and every one closes then too')
finish()
