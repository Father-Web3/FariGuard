"""Lists keep up with their publishers in a real Chrome: after a copy with a
date far ahead, or one that was far too long, the next normal copy is used. With
the daily check, with Update in Settings, and with a new version of Fari Guard."""
from contextlib import contextmanager
from pathlib import Path
import sys

from kit import Chrome, check, finish
sys.path.insert(0, str(Path(__file__).resolve().parents[3] / 'tests' / 'shared'))
from copies import LATER, LISTS, NAMES, copy, host, page, stored


@contextmanager
def fresh(**options):
    with Chrome({'news.test/': page(['ahead', 'long', 'right'])}, **options) as chrome:
        chrome.news, chrome.settings = chrome.tab('http://news.test/'), chrome.open('settings.html#lists')
        chrome.settings.wait_for_selector('[data-list=Georgian] button', state='attached')
        yield chrome


def publish(chrome, label, *args):
    for name in NAMES:
        chrome.pages[LISTS[name][1]] = copy(chrome.package, name, label, *args)


def blocked(chrome, label, names=NAMES):
    """The lists whose copy with this label is in use, seen from a web page."""
    chrome.hits.clear()
    chrome.news.goto('http://news.test/')
    return [n for n in names if f'http://{host(n, label)}/x.png' not in chrome.hits]


def daily(chrome, label, names=NAMES):
    """The daily check, now. Which of the copies with this label it brought."""
    chrome.hits.clear()
    chrome.ask("await chrome.alarms.create('list',{when:Date.now()+100,periodInMinutes:1440})")
    chrome.until(lambda: all('https://' + LISTS[n][1] in chrome.hits for n in NAMES), 40)
    # Another change is refused until the check is done.
    chrome.until(lambda: not chrome.send({'action': 'rules', 'custom': '', 'was': ''}).get('error'), 30, 0.3)
    chrome.until(lambda: blocked(chrome, label, names) == names, 3)
    return blocked(chrome, label, names)


def press(chrome, name):
    """Presses Update in Settings, for one list or for the domain and malware
    lists together. Returns what Settings says."""
    button = "document.getElementById('update')" if name in ('HaGeZi', 'malware') else \
        f"[...document.querySelectorAll('[data-list={name}] button')].find(b=>b.textContent==='Update')"
    return chrome.settings.evaluate(f'''async()=>{{const said=document.getElementById('status'), wait=ms=>new Promise(done=>setTimeout(done,ms));
      said.textContent='';{button}.click();
      for(let i=0;i<400 && (!said.textContent || said.textContent.endsWith('…'));i++) await wait(50);
      return said.textContent;}}''')


def rest(names, right):
    left = [n for n in names if n not in right]
    return f" (not {', '.join(left)})" if left else ''


with fresh() as chrome:
    print('Chrome', chrome.version)
    publish(chrome, 'ahead', LATER)
    check(daily(chrome, 'ahead') == NAMES, 'set up: copies with a date far ahead are in use')
    publish(chrome, 'right')
    for name in NAMES:
        said = press(chrome, name)
        check(blocked(chrome, 'right', [name]), f'Update takes the next right copy of {name} after one with a date far ahead: "{said}"')
    publish(chrome, 'ahead', LATER)
    daily(chrome, 'ahead')
    publish(chrome, 'right')
    right = daily(chrome, 'right')
    check(right == NAMES, 'the daily check takes the next right copies after ones with a date far ahead' + rest(NAMES, right))

with fresh() as chrome:
    publish(chrome, 'right')
    chrome.pages[LISTS['Georgian'][1]] = copy(chrome.package, 'Georgian', 'long', extra=300)
    check(daily(chrome, 'long', ['Georgian']) == ['Georgian'], 'set up: a copy of Fari List with 300 more filters is in use')
    chrome.pages[LISTS['Georgian'][1]] = copy(chrome.package, 'Georgian', 'right')
    check(daily(chrome, 'right', ['Georgian']) == ['Georgian'], 'the daily check takes the normal copy of Fari List after a much longer one')
    said = press(chrome, 'Georgian')
    check(blocked(chrome, 'right', ['Georgian']), f'Update takes the normal copy of Fari List after a much longer one: "{said}"')

with fresh(storage=stored(Chrome().package, 'ahead', LATER, days=2)) as chrome:
    left = blocked(chrome, 'ahead')
    check(not left, 'a new version of Fari Guard uses its own lists instead of saved ones with a date far ahead' + (f" (still {', '.join(left)})" if left else ''))
finish()
