"""On Android, Firefox can stop the background process. What Fari Guard knows
about the open tabs then comes back, but it never keeps a private tab. Desktop
Firefox never stops the process, so nothing is kept there."""
import json
import time

from kit import Fox, check, finish

PAGES = {'news.test/': '<h1>News</h1><script src="https://popads.net/a.js"></script><img src="https://doubleclick.net/b.gif">'}
ROWS = "return await answer({action:'read',id:%d,site:'news.test'})"


def android(name, text):
    """The same build, told that it runs on Android."""
    if name != 'background.js':
        return text
    assert text.count("?.os!=='android'") == 1
    return text.replace("?.os!=='android'", "?.os==='android'")


def read(fox, tab):
    said = fox.background(ROWS % tab)
    return said.get('blocked'), sorted((r['key'], r['count'], len(r['by'])) for r in said.get('rows', []))


def kept(fox):
    return fox.background('return await browser.storage.session.get()')


for change, label in ((android, 'Android'), (None, 'desktop')):
    with Fox(PAGES, change=change) as fox:
        fox.driver.get('https://news.test/')
        tab = fox.background("return (await browser.tabs.query({active:true}))[0].id")
        fox.until(lambda: len(read(fox, tab)[1]) == 2)
        time.sleep(.6)  # Firefox can ask for a file twice, and saving waits 0.3 s
        before = read(fox, tab)
        saved = json.dumps(kept(fox))
        fox.restart()
        after = read(fox, tab)
        if change:
            check(before[0] >= 2 and len(before[1]) == 2 and after == before, f'{label}: the count and its causes come back ({before} → {after})')
            fox.background("await browser.tabs.executeScript(%d,{code:'new Image().src=\"https://doubleclick.net/c.gif\"'})" % tab)
            fox.until(lambda: read(fox, tab)[0] == before[0] + 1)
            check(read(fox, tab) == (before[0] + 1, sorted([(k, n + (k.startswith('doubleclick')), by) for k, n, by in before[1]])), f'{label}: and go on from there, with no cause twice ({read(fox, tab)})')
        else:
            check(before[0] >= 2 and 'news.test' not in saved, f'{label}: nothing is kept')
        check('b.gif' not in saved and '/a.js' not in saved, f'{label}: no address is kept')
finish()
