"""Scriptlets: every function on a page, and when they must not run."""
from pathlib import Path
import json
import sys
import tempfile

from kit import Chrome, check, finish
sys.path.insert(0, str(Path(__file__).resolve().parents[3] / 'tests' / 'shared'))
from scriptlet_cases import LOOK, ON, STATE, judge, judge_state, pages, saved, site, state_pages

PAGES = pages(late=True)


def opener(chrome):
    page = chrome.context.new_page()

    def show(name, wait=0.5):
        page.goto(f'https://{site(name)}/')
        page.wait_for_timeout(wait * 1000)
        return page.evaluate('()=>window.out')
    return show


with Chrome(PAGES, storage=saved()) as chrome:
    show = opener(chrome)
    judge(check, show)
    check(show('curious') == [], f'a curious page finds nothing of Fari Guard ({show("curious")})')
    check(show('hostile') == 'listener timer end true', f'a page that changes what it can goes on ({show("hostile")})')


class Browser:
    def __init__(self, chrome):
        self.chrome = chrome
        self.new_tab()

    def open(self, url):
        self.page.goto(url)
        self.wait(0.4)

    def look(self):
        return self.page.evaluate('()=>(' + LOOK + ').map(x=>x===undefined?null:x)')

    def text(self, css):
        return self.page.text_content(css)

    def back(self):
        self.page.go_back()
        self.wait(0.4)

    def clear_cookies(self):
        self.chrome.context.clear_cookies()

    def send(self, message):
        return self.chrome.send(message)

    def profile(self, mode):
        reply = self.chrome.ask(f"const tab=(await chrome.tabs.query({{}})).find(t=>/^https?:/.test(t.url));await chrome.tabs.update(tab.id,{{active:true}});"
                                f"return chrome.runtime.sendMessage({{action:'profile',id:tab.id,mode:'{mode}',types:[],clean:false}})")
        assert not reply.get('error'), reply

    def hits(self):
        return self.chrome.hits

    def wait(self, seconds):
        self.page.wait_for_timeout(seconds * 1000)

    def new_tab(self):
        if getattr(self, 'page', None):
            self.page.close()
        self.page = self.chrome.context.new_page()

    def form(self, url):
        with self.page.expect_navigation():
            self.page.evaluate("url=>{const f=document.createElement('form');f.method='post';f.action=url;document.body.append(f);f.submit()}", url)


with Chrome(state_pages(late=True), storage=saved(STATE)) as chrome:
    b = Browser(chrome)
    judge_state(check, b)
    b.send({'action': 'rules', 'custom': STATE})
    seen = []
    for _ in range(10):
        chrome.sleep_worker()
        b.clear_cookies()
        b.open('https://state.test/')
        seen.append(b.look() == ON)
    check(all(seen), f'a page wakes a stopped worker and gets its scriptlets ({sum(seen)} of 10)')
    # A click on a link in the page, a new tab, and a page behind another tab.
    b.page.evaluate("()=>{const a=document.createElement('a');a.href='https://state.test/';a.target='_blank';document.body.append(a);a.click()}")
    b.wait(0.8)
    check(chrome.context.pages[-1].evaluate('()=>(' + LOOK + ')') == ON, 'so does a tab that a page opens')

# The first page after the browser starts.
with tempfile.TemporaryDirectory() as profile, Chrome(state_pages(late=True), storage=saved(STATE), profile=profile) as chrome:
    chrome.stop()
    chrome.start()
    page = chrome.tab('https://state.test/')
    page.wait_for_timeout(500)
    check(page.evaluate('()=>(' + LOOK + ')') == ON, 'a page after the browser started again gets its scriptlets')
finish()
