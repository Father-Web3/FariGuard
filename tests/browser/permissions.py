"""Fari Guard works the same without the permission to see every tab.

Its host permissions already give the address of every web page. Only Firefox's
own pages, blank tabs and pages made by a page (blob:) lose theirs.
"""
import json

from selenium.common.exceptions import TimeoutException

from kit import Fox, check, finish

BLOB = "window.open(window.URL.createObjectURL(new Blob(['<title>Made</title>made'],{type:'text/html'})))"
PAGES = {'news.test/': f'<!doctype html><title>News</title><button id=go onclick="{BLOB}">go</button><script>new Image().src="https://popads.net/a.gif"</script>',
         'news.test/data.json': '{}'}
SCAM = 'http://fari-guard-check.adjarabet.top/'


def look(allowed):
    """What the popup says beside each kind of page."""
    def change(name, text):
        if name != 'manifest.json':
            return text
        manifest = json.loads(text)
        manifest['permissions'] = [p for p in manifest['permissions'] if p != 'tabs'] + ['tabs'] * allowed
        return json.dumps(manifest)

    said = {}
    with Fox(PAGES, change=change) as fox:
        driver = fox.driver
        driver.get('https://news.test/')
        first = driver.current_window_handle
        driver.set_page_load_timeout(3)

        def popup(label):
            page = fox.open('popup.html', active=False)
            said[label] = fox.page(page, '''for(let i=0;i<60 && document.getElementById('sitePanel').hidden && document.getElementById('status').hidden;i++) await new Promise(done=>setTimeout(done,50));
                return [document.getElementById('sitePanel').hidden,document.getElementById('domain').textContent,document.getElementById('blocked').textContent,document.getElementById('status').textContent]''')
            # Firefox keeps six connections to one server, and every open page holds one.
            fox.background("await browser.tabs.remove((await browser.tabs.query({})).filter(t=>t.url?.endsWith('/popup.html')).map(t=>t.id))")

        popup('a website')
        for label, address in (('a file on a website', 'https://news.test/data.json'), ('a blank page', 'about:blank'), ('the warning page', SCAM), ('data:', 'data:text/html,x')):
            driver.switch_to.window(first)
            driver.switch_to.new_window('tab')
            try:
                driver.get(address)
            except TimeoutException:
                pass  # WebDriver can't tell when the warning page is there
            if address == SCAM:  # the kit talks to that page too
                fox.until(lambda: 'blocked' in fox.known)
            popup(label)
        driver.switch_to.window(first)
        count = len(driver.window_handles)
        driver.find_element('id', 'go').click()  # in an inline handler, URL alone is document.URL
        said['it opened'] = bool(fox.until(lambda: len(driver.window_handles) > count))
        popup('a page made by a page')
        said['every address seen'] = fox.background("return (await browser.tabs.query({})).filter(t=>t.url?.startsWith('https://news.test/')).length")
        fox.open('settings.html')
        popup('Settings')
        return fox.version, said, fox.background('return browser.runtime.getManifest().permissions')


version, without, _ = look(False)
print('Firefox', version, flush=True)
_, before, _ = look(True)
for label, said in before.items():
    check(without[label] == said, f'the same without the permission: {label} ({without[label]})')
check(without['it opened'], 'the page made by a page did open')
check(without['a website'][1] == 'news.test' and without['a website'][2] != '0' and all(without[k][0] for k in ('a blank page', 'the warning page', 'a page made by a page', 'Settings')),
      'the popup shows the website, and says it isn’t available elsewhere')
with Fox({}) as fox:
    names = fox.background('return browser.runtime.getManifest().permissions')
    check('tabs' not in names, f'Fari Guard doesn’t ask to access every tab ({", ".join(names)})')
finish()
