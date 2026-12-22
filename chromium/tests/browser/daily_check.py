"""When the daily check fails in a real Chrome, for example without a
connection, the next one comes the same day, also after a browser restart."""
from pathlib import Path
import sys
import time

from kit import Chrome, check, finish
sys.path.insert(0, str(Path(__file__).resolve().parents[3] / 'tests' / 'shared'))
from copies import LISTS, NAMES, copy


def wait(chrome):
    """Hours until Fari Guard's next check."""
    due = chrome.ask("return (await chrome.alarms.getAll()).filter(a=>!a.name.startsWith('trial:')).map(a=>a.scheduledTime)")
    return round((min(due) / 1000 - time.time()) / 3600, 1) if due else None


def now(chrome):
    """The next check, now: its own alarm goes off early. Waits for its end."""
    chrome.hits.clear()
    chrome.ask("""const next=(await chrome.alarms.getAll()).sort((a,b)=>a.scheduledTime-b.scheduledTime)[0];
      await chrome.alarms.create(next.name,{when:Date.now()+100,...(next.periodInMinutes?{periodInMinutes:next.periodInMinutes}:{})});""")
    asked = chrome.until(lambda: {n for n in NAMES if 'https://' + LISTS[n][1] in chrome.hits} == set(NAMES), 40)
    # Another change is refused until the check is done.
    chrome.until(lambda: not chrome.send({'action': 'rules', 'custom': '', 'was': ''}).get('error'), 30, 0.3)
    time.sleep(0.5)
    return asked


def dates(chrome):
    f, i = chrome.send({'action': 'filters'}), chrome.send({'action': 'info'})
    return str([f['dates'], i['version'], i['malware']['updated']])


def again(chrome):
    chrome.stop()
    chrome.start()


with Chrome({}) as chrome:
    print('Chrome', chrome.version)
    for name in NAMES:
        chrome.pages[LISTS[name][1]] = copy(chrome.package, name, 'first')
    check(now(chrome), 'set up: a daily check asks for every list')
    left, before = wait(chrome), dates(chrome)
    check(left is not None and 23 < left <= 24, f'after a daily check that worked, the next one is a day later (in {left} hours)')

    for name in NAMES:
        chrome.pages[LISTS[name][1]] = None
    now(chrome)
    check(dates(chrome) == before, 'without a connection every list keeps its copy')
    left = wait(chrome)
    check(left is not None and left <= 6, f'after a daily check without a connection, the next one is the same day (in {left} hours)')
    again(chrome)
    left = wait(chrome)
    check(left is not None and left <= 6, f'also after a browser restart (in {left} hours)')

    for name in NAMES:
        chrome.pages[LISTS[name][1]] = copy(chrome.package, name, 'next')
    chrome.pages[LISTS['EasyList'][1]] = 503
    now(chrome)
    left = wait(chrome)
    check(left is not None and left <= 6, f'the same when only one publisher is down (in {left} hours)')
finish()
