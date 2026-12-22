"""A settings file holds everything the person set. Loading one shows all of it
first, saves it in one go, and takes nothing Fari Guard couldn't have saved."""
from pathlib import Path
import sys

from kit import Fox, check, finish
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'shared'))
from settings_file import judge, judge_bad

READY = "return !document.getElementById('save').disabled && document.querySelectorAll('#sources .list').length>5"
BREAK = "const area=browser.storage.local;globalThis.realSet??=area.set.bind(area);area.set=%s;"

for test in (judge, judge_bad):
    with Fox({}) as fox:
        page = fox.open('settings.html#domains')
        fox.until(lambda: fox.page(page, READY))
        rest = [lambda on: fox.background(BREAK % ("async()=>{throw Error('disk full');}" if on else 'realSet')), fox.restart] if test is judge else []
        test(check, lambda js: fox.page(page, js, timeout=40), lambda: fox.background('return await browser.storage.local.get()'), fox.pages, fox.hits, *rest)
finish()
