"""A button that is clicked twice does its work once: in the popup, in Settings,
on the warning page and with the tool that hides elements. Saving is slowed
down in the copy, as on a slow computer, so the second click of a double click
comes while the first one still runs."""
import time

from kit import Chrome, check, finish

NEWS = '''<!doctype html><title>News</title><p id="a">a</p><p id="b">b</p><p id="c">c</p><p id="d">d</p>
<a id="offer" href="/offer">Offer</a><script src="https://cdn.taboola.com/a.js"></script>'''
SERVICE = 'cdn.taboola.com|script'
SCAM = 'http://fari-guard-check.adjarabet.top/'
SLOW = '''{const area=chrome.storage.local, set=area.set.bind(area);
area.set=async data=>{if('config' in data) await new Promise(done=>setTimeout(done,400));return set(data);};}
'''
# What a page shows in its status line goes to the page the test asks.
TELL = '''{const line=document.getElementById('status'), channel=new BroadcastChannel('said');
new MutationObserver(()=>{if(!line.hidden && line.textContent) channel.postMessage(line.textContent);})
  .observe(line,{childList:true,attributes:true});}
'''


def change(name, text):
    return SLOW + text if name == 'background.js' else TELL + text if name in ('popup.js', 'settings.js') else text


storage = {'config': {'autoDefault': True, 'auto': False, 'hidden': {'undo.test': ['#a', '#b', '#c', '#d']},
                      'sites': {'block.test': {'rules': {SERVICE: 'allow'}}}}}
pages = {name + '.test/': NEWS for name in ('undo', 'keep', 'block', 'pick')} | {
    'pick.test/offer': '<title>Offer</title>', 'first.test/': '<title>First</title>', 'second.test/': f'<title>Second</title><a href="{SCAM}">x</a>',
    'fari-guard-check.adjarabet.top/': '<title>Scam</title>'}

with Chrome(pages, change=change, storage=storage) as chrome:
    chrome.ask("window.said=[];new BroadcastChannel('said').onmessage=e=>said.push(e.data);"
               'window.asked=[];chrome.runtime.onMessage.addListener(m=>{asked.push(m.action);});')

    def twice(page, button):
        """Two clicks, 100 ms apart. The page may be gone before the second."""
        chrome.ask('said.length=asked.length=0')
        for _ in range(2):
            if not page.is_closed():
                try:
                    page.evaluate(f'()=>{{({button})?.click();}}')
                except Exception as e:
                    if 'closed' not in str(e):
                        raise
            time.sleep(0.1)

    def done():
        return chrome.ask("return [said,asked,(await chrome.storage.local.get('config')).config]")

    def popup(site, button):
        page = chrome.tab(f'http://{site}.test/')
        page.wait_for_timeout(300)
        shown = chrome.popup(f'http://{site}.test/')
        shown.wait_for_selector('#sitePanel')
        if 'saved' in button:
            shown.click('#repair')
        chrome.until(lambda: shown.evaluate(f'!!({button})'))
        page.bring_to_front()  # the popup only changes the page in front
        twice(shown, button)
        page.wait_for_timeout(1500)
        page.close()
        return done()

    said, asked, config = popup('undo', "document.getElementById('unhide')")
    check(config['hidden'].get('undo.test') == ['#a', '#b', '#c'], f"a double click on Undo hide brings back one item (left hidden: {config['hidden'].get('undo.test')})")

    said, asked, config = popup('block', "document.querySelector('#saved .row button')")
    check(config['sites']['block.test']['rules'] == {SERVICE: 'block'} and asked.count('block') == 1 and not said,
          f"a double click on Block saves it once and shows no error (asked {asked.count('block')} times, shown: {said})")

    page = chrome.tab('http://keep.test/')
    page.wait_for_timeout(300)
    chrome.until(lambda: chrome.ask('''const [tab]=await chrome.tabs.query({url:'http://keep.test/*'});
        return (await chrome.runtime.sendMessage({action:'test',id:tab.id,site:'keep.test',key:'%s',seconds:300})).ok''' % SERVICE))
    shown = chrome.popup('http://keep.test/')
    shown.wait_for_selector('#trial button')
    page.bring_to_front()
    twice(shown, "document.querySelector('#trial button')")
    page.wait_for_timeout(1500)
    said, asked, config = done()
    check(config['sites']['keep.test']['rules'] == {SERVICE: 'allow'} and asked.count('keep') == 1 and not said,
          f"a double click on Keep on site saves it once and shows no error (asked {asked.count('keep')} times, shown: {said})")
    page.close()

    chrome.pages['*'] = lambda request: time.sleep(0.5) or 404
    settings = chrome.open('settings.html')
    settings.wait_for_function("!document.getElementById('save').disabled")
    twice(settings, "document.getElementById('update')")
    settings.wait_for_timeout(1500)
    said = chrome.ask('return said')
    check(not any('in progress' in text for text in said), f'a double click on Check for updates checks once (shown: {said})')

    # The hide tool, with a real mouse: the second click must not reach the page.
    page = chrome.tab('http://pick.test/')
    chrome.until(lambda: chrome.ask('''const [tab]=await chrome.tabs.query({url:'http://pick.test/*'});
        return chrome.tabs.sendMessage(tab.id,{action:'pick'},{frameId:0}).catch(()=>false)'''))
    page.dblclick('#offer')
    page.wait_for_timeout(1500)
    check(page.title() == 'News', f'a double click with the hide tool doesn’t open the link it hides (page: {page.title()})')
    # Only that second click: a key press, or a click elsewhere, right after a
    # pick does what it always does.
    page.close()
    for what in ('a click elsewhere', 'the Enter key'):
        page = chrome.tab('http://pick.test/')
        page.evaluate('''()=>{const add=(id,top)=>{const b=document.createElement('button');b.id=id;b.textContent=id;b.style.cssText='position:absolute;left:300px;top:'+top+'px';b.onclick=()=>{window.hit=(window.hit||0)+1;};document.body.append(b);};add('item',200);add('other',300);}''')
        chrome.until(lambda: chrome.ask('''const [tab]=await chrome.tabs.query({url:'http://pick.test/*'});
            return chrome.tabs.sendMessage(tab.id,{action:'pick'},{frameId:0}).catch(()=>false)'''))
        page.mouse.click(310, 210)
        if what == 'a click elsewhere':
            page.mouse.click(310, 310)
        else:
            page.focus('#other')
            page.keyboard.press('Enter')
        hit = page.evaluate('window.hit')
        check(hit == 1, f'{what} right after hiding an item still works ({hit})')
        page.close()

    # The warning page: one page back, and one rule that goes with the tab.
    def warned():
        page = chrome.tab('http://first.test/')
        page.goto('http://second.test/')
        page.click('a')
        page.wait_for_selector('#back')
        page.wait_for_timeout(300)
        return page
    page = warned()
    page.dblclick('#back')
    page.wait_for_timeout(1000)
    check(page.title() == 'Second', f'a double click on Go back goes back one page (page: {page.title()})')
    # A click meant for what was there a moment before. The page is only looked
    # at from outside, so nothing waits before the clicks.
    page = chrome.tab('http://first.test/')
    page.goto('http://second.test/')
    page.click('a')
    page.wait_for_selector('#continue')
    page.evaluate("()=>{window.pressed=0;document.getElementById('continue').addEventListener('click',()=>{pressed++;});dispatchEvent(new Event('focus'));}")
    page.click('#continue')
    page.wait_for_timeout(300)
    check(page.evaluate('window.pressed') == 1 and '/blocked.html' in page.url, f'Continue anyway does nothing in the first moment ({page.url})')
    page.wait_for_timeout(400)
    page.click('#continue')
    page.wait_for_url(SCAM)
    check(True, 'and opens the site after that')
    page.close()
    page = warned()
    page.wait_for_timeout(400)
    rules = 'return (await chrome.declarativeNetRequest.getSessionRules()).length'
    before = chrome.ask(rules)
    page.dblclick('#continue')
    page.wait_for_url(SCAM)
    page.close()
    after = chrome.until(lambda: chrome.ask(rules) == before, 3) and before or chrome.ask(rules)
    check(after == before, f'a double click on Continue anyway leaves no rule behind when the tab closes ({after - before} left)')
finish()
