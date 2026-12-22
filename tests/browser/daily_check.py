"""When the daily check fails in a real Firefox, for example without a
connection, the next one comes the same day, also after a browser restart."""
from pathlib import Path
from tempfile import TemporaryDirectory
import sys
import time

from kit import Fox, check, finish
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'shared'))
from copies import LISTS, NAMES, copy


def wait(fox):
    """Hours until Fari Guard's next check."""
    due = fox.background('return (await browser.alarms.getAll()).map(a=>a.scheduledTime)')
    return round((min(due) / 1000 - time.time()) / 3600, 1) if due else None


def now(fox):
    """The next check, now: its own alarm goes off early. Waits for its end."""
    fox.hits.clear()
    fox.background("""const next=(await browser.alarms.getAll()).sort((a,b)=>a.scheduledTime-b.scheduledTime)[0];
      browser.alarms.create(next.name,{when:Date.now()+100,...(next.periodInMinutes?{periodInMinutes:next.periodInMinutes}:{})});""")
    asked = fox.until(lambda: {n for n in NAMES if 'https://' + LISTS[n][1] in fox.hits} == set(NAMES), 20)
    # Another change is refused until the check is done.
    fox.until(lambda: fox.page(settings, "return !(await browser.runtime.sendMessage({action:'rules',custom:'',was:''})).error"), 20, 0.3)
    time.sleep(0.5)
    return asked


def dates(fox):
    return fox.page(settings, "const f=await browser.runtime.sendMessage({action:'filters'}), i=await browser.runtime.sendMessage({action:'info'});return JSON.stringify([f.dates,i.version,i.malware.updated]);")


def again(fox):
    """A browser restart. Fari Guard keeps its storage and its alarms go."""
    fox.driver.quit()
    fox.start()
    return fox.open('settings.html')


with TemporaryDirectory() as folder, Fox({}, profile=folder) as fox:
    print('Firefox', fox.version)
    settings = fox.open('settings.html')
    for name in NAMES:
        fox.pages[LISTS[name][1]] = copy(fox.package, name, 'first')
    check(now(fox), 'set up: a daily check asks for every list')
    left, before = wait(fox), dates(fox)
    check(left is not None and 23 < left <= 24, f'after a daily check that worked, the next one is a day later (in {left} hours)')

    for name in NAMES:
        fox.pages[LISTS[name][1]] = None
    now(fox)
    check(dates(fox) == before, 'without a connection every list keeps its copy')
    left = wait(fox)
    check(left is not None and left <= 6, f'after a daily check without a connection, the next one is the same day (in {left} hours)')
    settings = again(fox)
    left = wait(fox)
    check(left is not None and left <= 6, f'also after a browser restart (in {left} hours)')

    for name in NAMES:
        fox.pages[LISTS[name][1]] = copy(fox.package, name, 'next')
    fox.pages[LISTS['EasyList'][1]] = 503
    now(fox)
    left = wait(fox)
    check(left is not None and left <= 6, f'the same when only one publisher is down (in {left} hours)')
finish()
