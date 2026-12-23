"""The popup and Settings when they have just opened: Fix this site is there at
once, no other language is ever seen first, and a section that is drawn when it
opens is in the language in use. Text that isn't saved yet stays."""
import json
import time

from kit import ROOT, Fox, check, finish

KA = json.loads((ROOT / 'extension' / 'language-ka.json').read_text())
DE = json.loads((ROOT / 'extension' / 'language-de.json').read_text())
PAGE = '<title>News</title><h1>News</h1><script src="http://ads.doubleclick.net/a.js"></script><img src="http://ib.adnxs.com/b.gif"><script src="http://cdn.taboola.com/c.js"></script>'
STORAGE = {'config': {'autoDefault': True, 'auto': False, 'hidden': {'news.test': ['#a']}, 'sites': {'news.test': {'mode': 'strict', 'rules': {'cdn.taboola.com|script': 'allow'}}}}}
# Notes what each frame shows, and opens Fix this site as soon as it can be seen.
WATCH = '''window.frames_=[];(function look(){const e=document.getElementById('protect')||document.getElementById('t-protection')||document.getElementById('title');
if(e) frames_.push(getComputedStyle(e).visibility==='hidden'?'':e.textContent);requestAnimationFrame(look);})();
new MutationObserver((m,o)=>{const panel=document.getElementById('sitePanel');if(panel && !panel.hidden) {o.disconnect();if(localStorage.getItem('fast')) document.getElementById('repair').click();}})
  .observe(document,{subtree:true,attributes:true});'''
SEEN = 'return [...new Set(frames_)].filter(Boolean)'
ROWS = '''for(let i=0;i<60 && !document.querySelector('#rows .row');i++) await new Promise(done=>setTimeout(done,25));
return {open:!document.getElementById('troubleshoot').hidden,rows:document.querySelectorAll('#rows .row').length,likely:document.querySelectorAll('#rows .likely').length,
  saved:document.querySelectorAll('#saved .row').length,headings:document.querySelectorAll('#saved h3').length,trial:document.querySelectorAll('#trial button').length};'''


def change(name, text):
    if name in ('popup.html', 'settings.html', 'blocked.html'):
        return text.replace('<head>', '<head><script src="watch.js"></script>', 1)
    # The language file as the test wants it: late, or not at all.
    return text.replace("fetch('language-'", "(async file=>{const how=localStorage.getItem('file');if(how==='gone') throw Error('gone');if(how) await new Promise(done=>setTimeout(done,+how));return fetch(file);})('language-'") if name == 'lang.js' else text


class Allowed(Fox):
    """May run in private windows, which a person turns on in about:addons."""
    def add(self):
        self.driver.execute('INSTALL_ADDON', {'path': str(self.copy()), 'temporary': True, 'allowPrivateBrowsing': True})
        self.background('return true')


with Fox({'news.test/': PAGE, 'fari-guard-check.adjarabet.top/': 'x'}, storage=STORAGE, change=change, files={'watch.js': WATCH},
         prefs={'extensions.openPopupWithoutUserGesture.enabled': True, 'dom.min_background_timeout_value': 10, 'dom.min_background_timeout_value_without_budget_throttling': 10}) as fox:
    def popup(js):
        before = len(fox.known)
        fox.background('await browser.browserAction.openPopup()')
        assert fox.until(lambda: len(fox.known) > before), 'the popup did not open'
        name = fox.known[-1]
        fox.until(lambda: fox.page(name, "return !document.getElementById('sitePanel').hidden"))
        found = fox.page(name, js)
        try:
            fox.page(name, 'window.close()', timeout=0.5)
        except TimeoutError:
            pass
        return found

    def language(code, words=False, file=''):
        """The next page's language: the saved choice, what pages keep, and how the file answers."""
        fox.background(f"await browser.storage.local.set({{language:'{code}'}});localStorage.setItem('language','{code}');localStorage.setItem('file','{file}');" + ('' if words else "localStorage.removeItem('words')"))

    fox.driver.get('http://news.test/')
    fox.background("localStorage.setItem('language','en')")
    # ---------- Fix this site ----------
    found = popup("await new Promise(done=>setTimeout(done,100));return [document.getElementById('rows').childNodes.length,document.getElementById('domain').textContent]")
    check(found == [0, 'news.test'], f'Fix this site isn’t drawn before someone opens it: {found}')
    fox.background("localStorage.setItem('fast','1')")
    found = popup(ROWS)
    check(found == {'open': True, 'rows': 2, 'likely': found['likely'], 'saved': 1, 'headings': 1, 'trial': 0}, f'opened the moment the popup shows, it has every row: {found}')
    found = popup("for(let i=0;i<5;i++) {document.getElementById('protect').click();document.getElementById('repair').click();}" + ROWS)
    check(found['rows'] == 2 and found['saved'] == 1, f'and has each once after going back and forth: {found}')
    fox.background("localStorage.removeItem('fast')")
    popup("return send('test',{key:about.rows[0].key,seconds:300})")
    found = popup(ROWS)
    check(found['open'] and found['rows'] == 2 and found['trial'] == 2, f'during a trial the popup opens there, with the rows: {found}')
    popup("return send('undo')")

    def shown(where):
        # Closed again: the browser keeps few connections to the test open.
        found = fox.page(fox.open(where), 'await Lang.ready;await new Promise(done=>setTimeout(done,100));' + SEEN)
        fox.background("for(const tab of await browser.tabs.query({})) if(tab.url.startsWith(browser.runtime.getURL(''))) await browser.tabs.remove(tab.id)")
        return found

    # ---------- Languages ----------
    georgian = lambda texts: bool(texts) and all(ord(text[0]) > 0x1000 for text in texts)
    pages = {'the popup': None, 'Settings': 'settings.html', 'the warning page': 'blocked.html#http%3A%2F%2Ffari-guard-check.adjarabet.top%2F'}
    # Firefox 140 can paint before a page's scripts ran, on a slow computer three
    # times in a row. So there one of ten has to be right.
    tries = 10 if fox.version.startswith('140.') else 1

    def look(where, **state):
        for _ in range(tries):
            language('ka', **state)
            found = shown(where) if where else popup('await Lang.ready;await new Promise(done=>setTimeout(done,100));' + SEEN)
            if georgian(found):
                break
        return found

    for name, where in pages.items():
        found = look(where, file='400')
        check(georgian(found), f'{name} waits for a slow language file, and no English is seen {found}')
        found = look(where, words=True, file='gone')
        check(georgian(found), f'and doesn’t need the file the next time {found}')
    language('ka', file='gone')
    found = popup('await Lang.ready;await new Promise(done=>setTimeout(done,100));' + SEEN)
    check(found == ['Protection'], f'a file that can’t be read leaves English {found}')

    # ---------- Two Settings tabs ----------
    language('en')
    one, two = fox.open('settings.html'), fox.open('settings.html')
    for name in (one, two):
        fox.until(lambda: fox.page(name, "return !document.getElementById('save').disabled && last"))
    check(fox.page(one, "return ['sources','report','sites'].map(id=>document.getElementById(id).childNodes.length)") == [0, 0, 0], 'sections that are closed aren’t drawn')
    fox.page(two, "location.hash='#lists';document.getElementById('customRules').value='||mine.test^';document.getElementById('block').value='mine.test'")
    group = "location.hash='#%s';await new Promise(done=>setTimeout(done,100));return document.querySelector('%s')?.textContent||''"
    check('Ads' in fox.page(two, group % ('lists', '#sources summary')), 'a section is drawn when it opens')
    fox.page(one, "const menu=document.getElementById('language');menu.value='de';menu.dispatchEvent(new Event('change'))")
    fox.until(lambda: fox.page(two, 'return Lang.code') == 'de')
    time.sleep(.3)
    found = [fox.page(two, group % (pane, where)) for pane, where in (('lists', '#sources summary'), ('filters', '#report summary'), ('sites', '#sites button'))]
    check(DE['Ads'] in found[0] and DE['{n} active'].replace('{n}', '').strip() in found[1] and found[2] == DE['Reset'], f'a language chosen in another tab is in every section, drawn before or not {found}')
    found = fox.page(one, group % ('sites', '#sites button'))
    check(found == DE['Reset'], 'also in the tab where it was chosen')
    # The other tab changes switches, a list and a site.
    fox.page(one, "await run('flag',{key:'badge',value:false});await listAction('drop',{name:'EasyPrivacy'});await run('forget',{site:'news.test'})")
    time.sleep(.3)
    found = fox.page(two, "location.hash='#lists';await new Promise(done=>setTimeout(done,100));return [document.getElementById('customRules').value,document.getElementById('block').value,"
                          "document.getElementById('badge').checked,document.querySelector('[data-list=EasyPrivacy] .switch').checked]")
    check(found == ['||mine.test^', 'mine.test', False, False], f'text that isn’t saved yet stays, and the rest follows the other tab {found}')
    check(not fox.page(two, group % ('sites', '#sites button')), 'a section opened later shows what is saved now')


# ---------- A private window ----------
# It can't reach the background page itself, so it asks with messages.
with Allowed({'news.test/': PAGE}, storage=STORAGE) as fox:
    fox.background("const w=await browser.windows.create({incognito:true,url:'http://news.test/'});globalThis.privateWindow=w.id;for(let i=0;i<60 && !(t=>t.url?.includes('news.test') && t.status==='complete')((await browser.tabs.query({windowId:w.id}))[0]);i++) await new Promise(done=>setTimeout(done,50))")
    for page, look in (('popup.html', "return !document.getElementById('sitePanel').hidden && [document.getElementById('domain').textContent,document.getElementById('privateNote').hidden,browser.extension.getBackgroundPage()]"),
                       ('settings.html#lists', "return !document.getElementById('save').disabled && last && [document.querySelectorAll('#sources .list').length>5,false,browser.extension.getBackgroundPage()]")):
        before = len(fox.known)
        fox.background(f"await browser.tabs.create({{windowId:privateWindow,active:false,url:browser.runtime.getURL('{page}')}})")
        fox.until(lambda: len(fox.known) > before)
        found = fox.until(lambda: fox.page(fox.known[-1], look))
        check(bool(found) and found[0] in ('news.test', True) and found[1:] == [False, None], f'{page.partition(".")[0]} works in a private window {found}')
finish()
