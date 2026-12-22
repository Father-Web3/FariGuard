"""A settings file holds everything the person set. Loading one shows all of it
first, saves it in one go, and takes nothing Fari Guard couldn't have saved."""
from pathlib import Path
import sys

from kit import Chrome, check, finish
sys.path.insert(0, str(Path(__file__).resolve().parents[3] / 'tests' / 'shared'))
from settings_file import judge, judge_bad

READY = "!document.getElementById('save').disabled && document.querySelectorAll('#sources .list').length>5"
BREAK = "const area=chrome.storage.local;globalThis.realSet??=area.set.bind(area);area.set=%s;"

for test in (judge, judge_bad):
    with Chrome({}) as chrome:
        page = chrome.open('settings.html#domains')
        page.wait_for_function(READY)
        rest = [lambda on: chrome.worker(BREAK % ("async()=>{throw Error('disk full');}" if on else 'realSet')), chrome.sleep_worker] if test is judge else []
        test(check, lambda js: page.evaluate('async()=>{%s}' % js), lambda: chrome.ask('return await chrome.storage.local.get()'), chrome.pages, chrome.hits, *rest)
finish()
