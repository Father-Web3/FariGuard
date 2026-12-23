"""A button that is clicked twice does its work once: in the popup, in Settings
and with the tool that hides elements. Saving is slowed down in the copy, as on
a phone, so the second click of a double click comes while the first one runs."""
import time

from selenium.webdriver import ActionChains

from kit import Fox, check, finish

NEWS = '''<!doctype html><title>News</title><p id="a">a</p><p id="b">b</p><p id="c">c</p><p id="d">d</p>
<a id="offer" href="/offer">Offer</a><script src="https://cdn.taboola.com/a.js"></script>'''
SERVICE = 'cdn.taboola.com|script'
SLOW = '''{const area=browser.storage.local, set=area.set.bind(area);
area.set=async data=>{if('config' in data) await new Promise(done=>setTimeout(done,400));return set(data);};}
globalThis.said=[];new BroadcastChannel('said').onmessage=e=>said.push(e.data);
globalThis.asked=[];browser.runtime.onMessage.addListener(m=>{asked.push(m.action);});
'''
# What a page shows in its status line goes to the background page, which stays.
TELL = '''{const line=document.getElementById('status'), channel=new BroadcastChannel('said');
new MutationObserver(()=>{if(!line.hidden && line.textContent) channel.postMessage(line.textContent);})
  .observe(line,{childList:true,attributes:true});}
'''


def change(name, text):
    return SLOW + text if name == 'background.js' else TELL + text if name in ('popup.js', 'settings.js') else text


storage = {'config': {'autoDefault': True, 'auto': False, 'hidden': {'undo.test': ['#a', '#b', '#c', '#d']},
                      'sites': {'block.test': {'rules': {SERVICE: 'allow'}}}}}
pages = {name + '.test/': NEWS for name in ('undo', 'keep', 'block', 'pick')} | {'pick.test/offer': '<title>Offer</title>'}

with Fox(pages, change=change, storage=storage) as fox:
    settings = fox.open('settings.html', active=False)
    fox.until(lambda: fox.page(settings, "return !document.getElementById('save').disabled"))

    def twice(who, button):
        """Two clicks, 100 ms apart. The page may be gone before the second."""
        fox.background('said.length=asked.length=0')
        for _ in range(2):
            try:
                fox.page(who, f'({button}).click();return 1', timeout=1)
            except (TimeoutError, RuntimeError):
                break
            time.sleep(0.1)

    def popup(site, button):
        fox.driver.get(f'http://{site}.test/')
        who = fox.open('popup.html', active=False)
        fox.until(lambda: fox.page(who, "return !document.getElementById('sitePanel').hidden"))
        if 'saved' in button:
            fox.page(who, "document.getElementById('repair').click()")
        fox.until(lambda: fox.page(who, f'return !!({button})'))
        twice(who, button)
        fox.until(lambda: not fox.background("return (await browser.tabs.query({})).some(t=>t.url?.includes('popup.html'))"), 5)
        time.sleep(0.5)
        return fox.background("return [said,asked,(await browser.storage.local.get('config')).config]")

    said, asked, config = popup('undo', "document.getElementById('unhide')")
    check(config['hidden'].get('undo.test') == ['#a', '#b', '#c'], f"a double click on Undo hide brings back one item (left hidden: {config['hidden'].get('undo.test')})")

    said, asked, config = popup('block', "document.querySelector('#saved .row button')")
    check(config['sites']['block.test']['rules'] == {SERVICE: 'block'} and asked.count('block') == 1 and not said,
          f"a double click on Block saves it once and shows no error (asked {asked.count('block')} times, shown: {said})")

    fox.driver.get('http://keep.test/')
    fox.until(lambda: fox.page(settings, '''const [tab]=await browser.tabs.query({url:'http://keep.test/*'});
        return (await browser.runtime.sendMessage({action:'test',id:tab.id,site:'keep.test',key:'%s',seconds:300})).ok''' % SERVICE))
    said, asked, config = popup('keep', "document.querySelector('#trial button')")
    check(config['sites']['keep.test']['rules'] == {SERVICE: 'allow'} and asked.count('keep') == 1 and not said,
          f"a double click on Keep on site saves it once and shows no error (asked {asked.count('keep')} times, shown: {said})")

    fox.pages['*'] = lambda request: time.sleep(0.5) or 404
    twice(settings, "document.getElementById('update')")
    time.sleep(1.5)
    said = fox.background('return said')
    check(not any('in progress' in text for text in said), f'a double click on Check for updates checks once (shown: {said})')

    # The hide tool, with a real mouse: the second click must not reach the page.
    fox.driver.get('http://pick.test/')
    fox.until(lambda: fox.background('''const [tab]=await browser.tabs.query({url:'http://pick.test/*'});
        return browser.tabs.sendMessage(tab.id,{action:'pick'},{frameId:0}).catch(()=>false)'''))
    ActionChains(fox.driver).double_click(fox.driver.find_element('id', 'offer')).perform()
    time.sleep(1.5)
    check(fox.driver.title == 'News', f'a double click with the hide tool doesn’t open the link it hides (page: {fox.driver.title})')
    # Only that second click: a key press, or a click elsewhere, right after a
    # pick does what it always does.
    # An item of its own each time: the one before stays hidden.
    for what, item in (('a click elsewhere', 'item'), ('the Enter key', 'thing')):
        fox.driver.get('http://pick.test/')
        fox.driver.execute_script('''const add=(id,top)=>{const b=document.createElement('button');b.id=id;b.textContent=id;b.style.cssText='position:absolute;left:300px;top:'+top+'px';b.onclick=()=>{window.hit=(window.hit||0)+1;};document.body.append(b);};add(arguments[0],200);add('other',300);''', item)
        fox.until(lambda: fox.background('''const [tab]=await browser.tabs.query({url:'http://pick.test/*'});
            return browser.tabs.sendMessage(tab.id,{action:'pick'},{frameId:0}).catch(()=>false)'''))
        other = fox.driver.find_element('id', 'other')
        fox.driver.execute_script('arguments[0].focus()', other)
        actions = ActionChains(fox.driver, duration=20).click(fox.driver.find_element('id', item))
        (actions.click(other) if what == 'a click elsewhere' else actions.send_keys('\ue007')).perform()
        hit = fox.driver.execute_script('return window.hit')
        check(hit == 1, f'{what} right after hiding an item still works ({hit})')
finish()
