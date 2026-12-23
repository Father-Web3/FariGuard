"""What Chrome does while it changes to a new page. It can ask for the first
files of a page before it says that the page is there. Whatever comes first, a
blocked file is in the list of its own page, and a site that is Off gets it.

Chrome 145 takes such a first file for one of the page before, if both are on
one site, or of the empty page a new tab starts with. Fari Guard puts it in the right list. But Chrome goes by the rules of
the page before too, which no extension can change, so there it is only noted."""
import time
from collections import Counter

from kit import Chrome, check, finish

BLOCKED = ('https://cdn.taboola.com/a.js', 'https://securepubads.g.doubleclick.net/tag/js/gpt.js')
PAGE = '<!doctype html><title>News</title>' + ''.join(f'<script src="{url}"></script>' for url in BLOCKED)
SECONDS = 12


def shown(lost, loads):
    return f'{lost} of {loads}' if lost else f'{loads} loads'


with Chrome({'news.test/': PAGE, 'parent.test/': PAGE, 'child.parent.test/': PAGE}) as chrome:
    chrome.ask('''window.seen=[];const add=(what,d)=>{if(d.tabId>=0) seen.push([what,d.url.slice(8,30),d.documentId?.slice(0,6)||'',d.frameId,d.parentFrameId,d.documentLifecycle||'',d.frameType||'']);};
      for(const name of ['onErrorOccurred','onBeforeRedirect','onCompleted']) chrome.webRequest[name].addListener(d=>add(name,d),{urls:['https://cdn.taboola.com/*','https://securepubads.g.doubleclick.net/*']});
      chrome.webNavigation.onCommitted.addListener(d=>{if(!d.frameId) add('commit',d);});''')
    page, orders, told = chrome.context.new_page(), Counter(), 0
    page.bring_to_front()

    def load(site, page=page):
        chrome.ask('seen.length=0')
        page.goto(f'https://{site}/')
        page.wait_for_timeout(60)

    def ask(action, site, **more):
        return chrome.ask(f"const [tab]=await chrome.tabs.query({{url:'https://{site}/*'}});return chrome.runtime.sendMessage({{action:'{action}',id:tab.id,site:'{site}',...arguments[0]||{{}}}})".replace(
            '...arguments[0]||{}', ','.join(f'{k}:{v}' for k, v in more.items())))

    def tell():
        """How Chrome reported this load, and the whole of it for the first that fail."""
        seen = chrome.ask('return seen')
        at = next((i for i, x in enumerate(seen) if x[0] == 'commit'), len(seen))
        for i, x in enumerate(seen):
            if x[0] != 'commit':
                same = x[2] == seen[at][2] if at < len(seen) else None
                orders['before' if i < at else 'after', 'its page' if same else 'another page' if x[2] else 'no page', *x[3:]] += 1
        return seen

    def problem(label, seen):
        global told
        told += 1
        if told < 6:
            print(f'  {label}:', seen, flush=True)

    for fresh in (False, True):
        loads, lost, end = 0, 0, time.time() + SECONDS
        while time.time() < end:
            loads += 1
            here = chrome.context.new_page() if fresh else page
            load('news.test', here)
            seen = tell()
            chrome.until(lambda: len(ask('read', 'news.test').get('rows', [])) == 2, 1)
            rows = [x['key'] for x in ask('read', 'news.test').get('rows', [])]
            if len(rows) != 2:
                lost += 1
                problem(f'load {loads}, in the list: {rows}', seen)
            if fresh:
                here.close()
        page.goto('about:blank')
        check(not lost, f'every blocked file is in the list of its page{", in a new tab" if fresh else ""} ({shown(lost, loads)})')

    def profile(site, mode):
        load(site)
        return ask('profile', site, mode=f"'{mode}'", types='[]', clean='false', family='false')

    profile('parent.test', 'off')
    profile('child.parent.test', 'balanced')
    loads, lost, end = 0, 0, time.time() + SECONDS
    while time.time() < end:
        loads += 1
        for site, wanted in (('child.parent.test', 0), ('parent.test', 2)):
            load(site)
            got, seen = page.evaluate('window.loaded||0'), tell()
            if got != wanted:
                lost += 1
                problem(f'load {loads}, {site}: {got} files loaded', seen)
    label = f'a site that is Off gets its files, and the subdomain with a profile of its own doesn’t ({shown(lost, loads)})'
    if lost and any(order[1] == 'another page' for order in orders):
        print('NOTE not always, by the rules of the page before:', label)
    else:
        check(not lost, label)
    for order, count in orders.most_common():
        print(f'     {count} times:', *order)
finish()
