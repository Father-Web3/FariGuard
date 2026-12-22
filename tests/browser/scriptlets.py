"""Scriptlets: every function on a page, and when they must not run."""
from pathlib import Path
import base64
import json
import sys
import tempfile
import time

from kit import Fox, check, finish
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'shared'))
from scriptlet_cases import LOOK, STATE, judge, judge_state, pages, saved, site, state_pages

PAGES = pages(late=False)


def opener(fox):
    def show(name, wait=0.5):
        fox.driver.get(f'https://{site(name)}/')
        time.sleep(wait)
        return fox.driver.execute_script('return window.wrappedJSObject?wrappedJSObject.out:window.out')
    return show


with Fox(PAGES, storage=saved()) as fox:
    show = opener(fox)
    judge(check, show)
    check(show('curious') == [], f'a curious page finds nothing of Fari Guard ({show("curious")})')
    check(show('hostile') == 'listener timer end true', f'a page that changes what it can goes on ({show("hostile")})')


class Browser:
    def __init__(self, fox, page):
        self.fox, self.page = fox, page
        self.driver = fox.driver

    def open(self, url):
        self.driver.get(url)
        time.sleep(0.4)

    def look(self):
        return self.driver.execute_script('return ' + LOOK)

    def text(self, css):
        return self.driver.execute_script(f"return document.querySelector('{css}').textContent")

    def back(self):
        self.driver.back()
        time.sleep(0.4)

    def clear_cookies(self):
        self.driver.delete_all_cookies()  # those of the open page

    def send(self, message):
        return self.fox.page(self.page, f'return browser.runtime.sendMessage({json.dumps(message)})')

    def profile(self, mode):
        self.send_tab(f"{{action:'profile',id:tab.id,mode:'{mode}',types:[],clean:false}}")

    def send_tab(self, message):
        reply = self.fox.page(self.page, f"const tab=(await browser.tabs.query({{active:true}})).find(t=>/^http/.test(t.url));return browser.runtime.sendMessage({message})")
        assert not reply.get('error'), reply

    def hits(self):
        return self.fox.hits

    def wait(self, seconds):
        time.sleep(seconds)

    def new_tab(self):
        self.driver.switch_to.new_window('tab')

    def form(self, url):
        self.driver.execute_script("const f=document.createElement('form');f.method='post';f.action=arguments[0];document.body.append(f);f.submit()", url)


with Fox(state_pages(late=False), storage=saved(STATE)) as fox:
    judge_state(check, Browser(fox, fox.open('settings.html', active=False)))

# The first page after the browser starts, and one in a private window.
FIRST = 'return [window.first,document.cookie]'
with tempfile.TemporaryDirectory() as profile:
    for turn in ('the first start', 'the next start'):
        with Fox(state_pages(late=False), storage=saved(STATE), profile=profile, install=False) as fox:
            fox.driver.execute('INSTALL_ADDON', {'addon': base64.b64encode(fox.copy().read_bytes()).decode(), 'temporary': True, 'allowPrivateBrowsing': True})
            with fox.ready:
                fox.turns['background'] = fox.turns.get('background', 0)
            fox.driver.get('https://state.test/')
            found = fox.driver.execute_script(FIRST)
            check(found[0] is True, f'{turn}: right after it, scriptlets still come before the page’s first script ({found})')
            before = set(fox.driver.window_handles)
            fox.background("await browser.windows.create({incognito:true,url:'https://state.test/'})")
            window = fox.until(lambda: set(fox.driver.window_handles) - before)
            fox.driver.switch_to.window(window.pop())
            fox.until(lambda: fox.driver.execute_script('return document.readyState') == 'complete' and 'state' in fox.driver.current_url)
            found = fox.driver.execute_script(FIRST)
            check(found == [True, 'cookie_consent=no'], f'{turn}: a private window gets them too ({found})')
finish()
