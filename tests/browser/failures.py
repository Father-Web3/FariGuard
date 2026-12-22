"""When something a person asked for fails, they are told: choosing a language,
hiding an item on a page and checking for updates."""
import json
import re

from selenium.webdriver import ActionChains

from kit import ROOT, Fox, check, finish

PICK = re.compile('Click to hide|დააწკაპუნეთ')
DEEP = '<div>' * 45 + '<p id="1deep">Deep inside</p>' + '</div>' * 45
PAGE = f'<!doctype html><title>News</title><style>body{{min-height:600px}}</style><h1>News</h1><p class="ad">Offer</p>{DEEP}'

# The background page's saves fail while `full` is set.
FAIL = '''globalThis.full=false;{const area=browser.storage.local, set=area.set.bind(area);
area.set=async data=>{if(full) throw Error('An unexpected error occurred');return set(data);};}
'''


def change(name, text):
    # The page can't read the tool's label. In this copy the test can.
    return FAIL + text if name == 'background.js' else text.replace("mode:'closed'", "mode:'open'") if name == 'content.js' else text


storage = {'config': {'autoDefault': True, 'auto': False, 'hidden': {'many.test': [f'#item{i}' for i in range(100)]}}}
pages = {'news.test/': PAGE, 'many.test/': PAGE}

with Fox(pages, change=change, storage=storage) as fox:
    # ---------- The language ----------
    settings = fox.open('settings.html', active=False)
    fox.until(lambda: fox.page(settings, "return !document.getElementById('save').disabled"))
    shown = fox.page(settings, '''browser.storage.local.set=async()=>{throw Error('An unexpected error occurred');};
        const menu=document.getElementById('language'), line=document.getElementById('status');line.hidden=true;
        menu.value='ka';menu.dispatchEvent(new Event('change'));
        await new Promise(done=>setTimeout(done,500));
        return {said:line.hidden?'':line.textContent,lang:document.documentElement.lang,menu:menu.value,
          saved:(await browser.storage.local.get('language')).language||'en',next:localStorage.getItem('language')||'en'};''')
    check(shown['said'], f"Settings says so when the language can’t be saved (says: “{shown['said']}”)")
    check(shown['lang'] == shown['menu'] == shown['next'] == shown['saved'],
          f"and shows the language that is saved (saved {shown['saved']}, page {shown['lang']}, menu {shown['menu']}, next page {shown['next']})")
    fox.page(settings, "localStorage.setItem('language','en')")

    # ---------- Check for updates ----------
    # The domain list arrives and the malware list, asked for by the same
    # button, doesn't.
    fox.pages['raw.githubusercontent.com/hagezi/dns-blocklists/main/wildcard/light-onlydomains.txt'] = (ROOT / 'extension' / 'light.txt').read_text()
    settings = fox.open('settings.html', active=False)
    fox.until(lambda: fox.page(settings, "return !document.getElementById('save').disabled"))
    said = fox.page(settings, '''const line=document.getElementById('status');document.getElementById('update').click();
        for(let i=0;i<20 && /^$|Checking/.test(line.textContent);i++) await new Promise(done=>setTimeout(done,1000));
        return line.textContent;''', timeout=30)
    check('malware' in said.lower(), f'Check for updates says so when the malware list couldn’t be downloaded (says: “{said}”)')

    # ---------- Hiding an item ----------
    def hide(site, element, wait=10):
        """Clicks an element with the hide tool, started from the popup.
        Returns what Fari Guard then says on the page, and what is hidden."""
        fox.driver.get(f'http://{site}.test/')
        fox.driver.execute_script("for(const e of document.querySelectorAll('*')) e.setAttribute('data-page','')")
        popup = fox.open('popup.html', active=False)
        fox.until(lambda: fox.page(popup, "return !document.getElementById('sitePanel').hidden"))
        texts = "return [...document.querySelectorAll('*:not([data-page])')].map(e=>(e.shadowRoot||e).textContent).join(' ').trim()"

        def started():
            # The tool answers once the page has finished loading.
            try:
                fox.page(popup, "document.getElementById('pick').click();return 1", timeout=1)
            except (TimeoutError, RuntimeError):
                pass
            return fox.until(lambda: PICK.search(fox.driver.execute_script(texts)), 1)
        assert fox.until(started, 15), f'the hide tool did not start on {fox.driver.current_url}, asked by {popup} of {fox.known}'
        if element:
            fox.driver.find_element('css selector', element).click()
        else:
            fox.driver.execute_script('scrollTo(0,0)')
            size = fox.driver.execute_script('return [innerWidth,innerHeight]')
            ActionChains(fox.driver).move_by_offset(size[0] - 30, size[1] - 10).click().perform()
            ActionChains(fox.driver).move_by_offset(30 - size[0], 10 - size[1]).perform()
        said = lambda: (text := fox.driver.execute_script(texts)) and not PICK.search(text) and text
        said = fox.until(said, wait) or ''
        return said, fox.background("return (await browser.storage.local.get('config')).config.hidden[%s+'.test']||[]" % json.dumps(site))

    said, hidden = hide('many', '.ad')
    check(len(hidden) == 100 and said, f'the page says so when 100 items are hidden there already (says: “{said}”)')
    said, hidden = hide('news', '[id="1deep"]')
    check(not hidden and said, f'the page says so when an item is nested too deep to name (says: “{said}”)')
    said, hidden = hide('news', None)
    check(not hidden and said, f'the page says so when the click was on nothing that can be hidden (says: “{said}”)')
    fox.background('full=true')
    said, hidden = hide('news', '.ad')
    fox.background('full=false')
    check(not hidden and said, f'the page says so when the hidden item can’t be saved (says: “{said}”)')
    # In the language in use, with the browser's own words last.
    fox.background("await browser.storage.local.set({language:'ka'});localStorage.setItem('language','ka')")
    said, hidden = hide('many', '.ad')
    check('დამალულია უკვე 100 ელემენტი' in said, f'in Georgian too (says: “{said}”)')
    fox.background('full=true')
    said, hidden = hide('news', '.ad')
    fox.background('full=false')
    check(re.search('ბრაუზერმა ეს ვერ შეინახა: (?:An unexpected|IO) error', said), f'and with the browser’s own words after ours (says: “{said}”)')
    fox.background("await browser.storage.local.set({language:'en'});localStorage.setItem('language','en')")
    said, hidden = hide('news', '.ad', wait=1)
    check(len(hidden) == 1, f'and an ordinary item is still hidden ({hidden})')
finish()
