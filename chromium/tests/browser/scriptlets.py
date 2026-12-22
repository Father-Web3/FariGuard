"""Scriptlets: every function on a page, and when they must not run."""
from pathlib import Path
import json
import sys
import tempfile

from kit import Chrome, check, finish
sys.path.insert(0, str(Path(__file__).resolve().parents[3] / 'tests' / 'shared'))
from scriptlet_cases import CASES, CSP, FILTERS, judge, pages, saved, site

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
finish()
