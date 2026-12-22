"""Scriptlets: every function on a page, and when they must not run."""
from pathlib import Path
import json
import sys
import tempfile
import time

from kit import Fox, check, finish
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'shared'))
from scriptlet_cases import CASES, CSP, FILTERS, judge, pages, saved, site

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
finish()
