"""When something a person asked for fails, they are told: choosing a language,
hiding an item on a page and checking for updates."""
import re

from kit import EXT, Chrome, check, finish

PICK = re.compile('Click to hide|დააწკაპუნეთ')
DEEP = '<div>' * 45 + '<p id="1deep">Deep inside</p>' + '</div>' * 45
PAGE = f'<!doctype html><title>News</title><style>body{{min-height:600px}}</style><h1>News</h1><p class="ad">Offer</p>{DEEP}'

# The worker's saves fail while `full` is set.
FAIL = '''globalThis.full=false;{const area=chrome.storage.local, set=area.set.bind(area);
area.set=async data=>{if(full) throw Error('IO error: disk full');return set(data);};}
'''


def change(name, text):
    # The page can't read the tool's label. In this copy the test can.
    return FAIL + text if name == 'background.js' else text.replace("mode:'closed'", "mode:'open'") if name == 'content.js' else text


storage = {'config': {'autoDefault': True, 'auto': False, 'hidden': {'many.test': [f'#item{i}' for i in range(100)]}}}
pages = {'news.test/': PAGE, 'many.test/': PAGE}

with Chrome(pages, change=change, storage=storage) as chrome:
    # ---------- The language ----------
    settings = chrome.open('settings.html')
    chrome.until(lambda: settings.evaluate("!document.getElementById('save').disabled"))
    settings.evaluate('''()=>{chrome.storage.local.set=async()=>{throw Error('IO error: disk full');};document.getElementById('status').hidden=true;}''')
    settings.select_option('#language', 'ka')
    settings.wait_for_timeout(500)
    shown = settings.evaluate('''async()=>{const line=document.getElementById('status');
        return {said:line.hidden?'':line.textContent,lang:document.documentElement.lang,menu:document.getElementById('language').value,
          saved:(await chrome.storage.local.get('language')).language||'en',next:localStorage.getItem('language')||'en'};}''')
    check(shown['said'], f"Settings says so when the language can’t be saved (says: “{shown['said']}”)")
    check(shown['lang'] == shown['menu'] == shown['next'] == shown['saved'],
          f"and shows the language that is saved (saved {shown['saved']}, page {shown['lang']}, menu {shown['menu']}, next page {shown['next']})")
    settings.evaluate("localStorage.setItem('language','en')")
    settings.close()

    # ---------- Check for updates ----------
    # The domain list arrives and the malware list, asked for by the same
    # button, doesn't.
    chrome.pages['raw.githubusercontent.com/hagezi/dns-blocklists/main/wildcard/light-onlydomains.txt'] = (EXT / 'light.txt').read_text()
    settings = chrome.open('settings.html')
    chrome.until(lambda: settings.evaluate("!document.getElementById('save').disabled"))
    settings.click('#update')
    line = lambda: settings.evaluate("document.getElementById('status').textContent")
    assert chrome.until(lambda: line() and 'Checking' not in line()), 'the check did not end'
    said = line()
    check('malware' in said.lower(), f'Check for updates says so when the malware list couldn’t be downloaded (says: “{said}”)')
    settings.close()

    # ---------- Hiding an item ----------
    def hide(site, element, wait=10):
        """Clicks an element with the hide tool, started from the popup.
        Returns what Fari Guard then says on the page, and what is hidden."""
        page = chrome.tab(f'http://{site}.test/')
        page.evaluate("()=>{for(const e of document.querySelectorAll('*')) e.setAttribute('data-page','')}")
        popup = chrome.popup(f'http://{site}.test/')
        chrome.until(lambda: popup.evaluate("!document.getElementById('sitePanel').hidden"))
        popup.click('#pick')
        page.bring_to_front()
        texts = "()=>[...document.querySelectorAll('*:not([data-page])')].map(e=>(e.shadowRoot||e).textContent).join(' ').trim()"
        assert chrome.until(lambda: PICK.search(page.evaluate(texts))), 'the hide tool did not start'
        if element:
            page.click(element)
        else:
            size = page.viewport_size
            page.mouse.click(size['width'] - 30, size['height'] - 10)
        said = lambda: (text := page.evaluate(texts)) and not PICK.search(text) and text
        for _ in range(wait * 10):
            if said():
                break
            page.wait_for_timeout(100)
        found = said() or '', chrome.ask(f"return (await chrome.storage.local.get('config')).config.hidden['{site}.test']||[]")
        page.close()
        return found

    said, hidden = hide('many', '.ad')
    check(len(hidden) == 100 and said, f'the page says so when 100 items are hidden there already (says: “{said}”)')
    said, hidden = hide('news', '[id="1deep"]')
    check(not hidden and said, f'the page says so when an item is nested too deep to name (says: “{said}”)')
    said, hidden = hide('news', None)
    check(not hidden and said, f'the page says so when the click was on nothing that can be hidden (says: “{said}”)')
    chrome.worker('full=true')
    said, hidden = hide('news', '.ad')
    chrome.worker('full=false')
    check(not hidden and said, f'the page says so when the hidden item can’t be saved (says: “{said}”)')
    # In the language in use, with the browser's own words last.
    chrome.ask("await chrome.storage.local.set({language:'ka'});localStorage.setItem('language','ka')")
    said, hidden = hide('many', '.ad')
    check('დამალულია უკვე 100 ელემენტი' in said, f'in Georgian too (says: “{said}”)')
    chrome.worker('full=true')
    said, hidden = hide('news', '.ad')
    chrome.worker('full=false')
    check(re.search('ბრაუზერმა ეს ვერ შეინახა: (?:An unexpected|IO) error', said), f'and with the browser’s own words after ours (says: “{said}”)')
    chrome.ask("await chrome.storage.local.set({language:'en'});localStorage.setItem('language','en')")
    said, hidden = hide('news', '.ad', wait=1)
    check(len(hidden) == 1, f'and an ordinary item is still hidden ({hidden})')
finish()
