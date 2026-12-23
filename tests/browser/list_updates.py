"""Lists keep up with their publishers in a real Firefox: after a copy with a
date far ahead, or one that was far too long, the next normal copy is used. With
the daily check, with Update in Settings, and with a new version of Fari Guard."""
from contextlib import contextmanager
from pathlib import Path
import sys

from kit import Fox, check, finish
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'shared'))
from copies import LATER, LISTS, NAMES, copy, host, page, stored


@contextmanager
def fresh(**options):
    with Fox({'news.test/': page(['ahead', 'long', 'right'])}, **options) as fox:
        fox.open('settings.html#lists', active=False)
        fox.until(lambda: fox.page('settings', "return document.querySelectorAll('[data-list]').length"), 20)
        yield fox


def publish(fox, label, *args):
    for name in NAMES:
        fox.pages[LISTS[name][1]] = copy(fox.package, name, label, *args)


def blocked(fox, label, names=NAMES):
    """The lists whose copy with this label is in use, seen from a web page."""
    fox.hits.clear()
    fox.driver.get('http://news.test/')
    return [n for n in names if f'http://{host(n, label)}/x.png' not in fox.hits]


def daily(fox, label, names=NAMES):
    """The daily check, now. Which of the copies with this label it brought."""
    fox.hits.clear()
    fox.background("browser.alarms.create('list',{when:Date.now()+100,periodInMinutes:1440})")
    fox.until(lambda: all('https://' + LISTS[n][1] in fox.hits for n in NAMES), 20)
    # Another change is refused until the check is done.
    fox.until(lambda: fox.page('settings', "return !(await browser.runtime.sendMessage({action:'rules',custom:'',was:''})).error"), 20, 0.3)
    fox.until(lambda: blocked(fox, label, names) == names, 3)
    return blocked(fox, label, names)


def press(fox, name):
    """Presses Update in Settings, for one list or for the domain and malware
    lists together. Returns what Settings says."""
    button = "document.getElementById('update')" if name in ('HaGeZi', 'malware') else \
        f"[...document.querySelectorAll('[data-list={name}] button')].find(b=>b.textContent==='Update')"
    return fox.page('settings', f'''const said=document.getElementById('status'), wait=ms=>new Promise(done=>setTimeout(done,ms));
      said.textContent='';{button}.click();
      for(let i=0;i<300 && (!said.textContent || said.textContent.endsWith('…'));i++) await wait(50);
      return said.textContent;''')


def rest(names, right):
    left = [n for n in names if n not in right]
    return f" (not {', '.join(left)})" if left else ''


with fresh() as fox:
    print('Firefox', fox.version)
    publish(fox, 'ahead', LATER)
    check(daily(fox, 'ahead') == NAMES, 'set up: copies with a date far ahead are in use')
    publish(fox, 'right')
    for name in NAMES:
        said = press(fox, name)
        check(blocked(fox, 'right', [name]), f'Update takes the next right copy of {name} after one with a date far ahead: "{said}"')
    publish(fox, 'ahead', LATER)
    daily(fox, 'ahead')
    publish(fox, 'right')
    right = daily(fox, 'right')
    check(right == NAMES, 'the daily check takes the next right copies after ones with a date far ahead' + rest(NAMES, right))

with fresh() as fox:
    publish(fox, 'right')
    fox.pages[LISTS['Georgian'][1]] = copy(fox.package, 'Georgian', 'long', extra=300)
    check(daily(fox, 'long', ['Georgian']) == ['Georgian'], 'set up: a copy of Fari List with 300 more filters is in use')
    fox.pages[LISTS['Georgian'][1]] = copy(fox.package, 'Georgian', 'right')
    check(daily(fox, 'right', ['Georgian']) == ['Georgian'], 'the daily check takes the normal copy of Fari List after a much longer one')
    said = press(fox, 'Georgian')
    check(blocked(fox, 'right', ['Georgian']), f'Update takes the normal copy of Fari List after a much longer one: "{said}"')

with fresh(storage=stored(Fox().package, 'ahead', LATER, days=2)) as fox:
    left = blocked(fox, 'ahead')
    check(not left, 'a new version of Fari Guard uses its own lists instead of saved ones with a date far ahead' + (f" (still {', '.join(left)})" if left else ''))
finish()
