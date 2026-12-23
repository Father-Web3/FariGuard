"""The popup and Settings when they have just opened: Fix this site is there at
once, no other language is ever seen first, and a section that is drawn when it
opens is in the language in use. Text that isn't saved yet stays."""
import json
import time

from kit import EXT, Chrome, check, finish

KA = json.loads((EXT / 'language-ka.json').read_text())
DE = json.loads((EXT / 'language-de.json').read_text())
PAGE = '<title>News</title><h1>News</h1><script src="https://ads.doubleclick.net/a.js"></script><img src="https://ib.adnxs.com/b.gif"><script src="https://cdn.taboola.com/c.js"></script>'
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


with Chrome({'news.test/': PAGE, 'fari-guard-check.adjarabet.top/': 'x'}, storage=STORAGE, change=change, files={'watch.js': WATCH}) as chrome:
    def popup(js):
        page = chrome.popup('https://news.test/')
        chrome.until(lambda: page.evaluate("!document.getElementById('sitePanel').hidden"))
        found = page.evaluate('async()=>{%s}' % js)
        page.close()
        return found

    def language(code, words=False, file=''):
        """The next page's language: the saved choice, what pages keep, and how the file answers."""
        chrome.ask(f"await chrome.storage.local.set({{language:'{code}'}});localStorage.setItem('language','{code}');localStorage.setItem('file','{file}');" + ('' if words else "localStorage.removeItem('words')"))

    def shown(where):
        page = chrome.open(where)
        found = page.evaluate('async()=>{await Lang.ready;await new Promise(done=>setTimeout(done,100));%s}' % SEEN)
        page.close()
        return found

    news = chrome.tab('https://news.test/')
    chrome.ask("localStorage.setItem('language','en')")
    # ---------- Fix this site ----------
    found = popup("await new Promise(done=>setTimeout(done,300));return [document.getElementById('rows').childNodes.length,document.getElementById('domain').textContent]")
    check(found == [0, 'news.test'], f'Fix this site isn’t drawn before someone opens it: {found}')
    chrome.ask("localStorage.setItem('fast','1')")
    found = popup(ROWS)
    check(found == {'open': True, 'rows': 2, 'likely': found['likely'], 'saved': 1, 'headings': 1, 'trial': 0}, f'opened the moment the popup shows, it has every row: {found}')
    found = popup("for(let i=0;i<5;i++) {document.getElementById('protect').click();document.getElementById('repair').click();}" + ROWS)
    check(found['rows'] == 2 and found['saved'] == 1, f'and has each once after going back and forth: {found}')
    chrome.ask("localStorage.removeItem('fast')")
    # Changes need the page's tab in front, as it is below a real popup.
    act = "for(const tab of await chrome.tabs.query({})) await chrome.tabs.update(tab.id,{active:true});"
    popup(act + "return send('test',{key:about.rows[0].key,seconds:300})")
    found = popup(ROWS)
    check(found['open'] and found['rows'] == 2 and found['trial'] == 2, f'during a trial the popup opens there, with the rows: {found}')
    popup(act + "return send('undo')")

    # ---------- Languages ----------
    language('ka', file='400')
    found = popup('await new Promise(done=>setTimeout(done,100));' + SEEN)
    check(found == [KA['Protection']], f'a slow language file: the popup waits, and no English is seen {found}')
    language('ka', words=True, file='gone')
    found = popup('await new Promise(done=>setTimeout(done,100));' + SEEN)
    check(found == [KA['Protection']], f'the next popup doesn’t need the file {found}')
    for where, text in (('settings.html', 'Protection'), ('blocked.html#http%3A%2F%2Ffari-guard-check.adjarabet.top%2F', None)):
        language('ka', words=True, file='gone')
        found = shown(where)
        check(found and all(ord(x[0]) > 0x1000 for x in found) and (not text or found == [KA[text]]), f'nor does {where.partition(".")[0]} {found}')
        language('ka', file='400')
        found = shown(where)
        check(found and all(ord(x[0]) > 0x1000 for x in found), f'and it waits for a slow file {found}')
    language('ka', file='gone')
    found = popup('await new Promise(done=>setTimeout(done,100));' + SEEN)
    check(found == ['Protection'], f'a file that can’t be read leaves English {found}')

    # ---------- Two Settings tabs ----------
    language('en')
    one, two = chrome.open('settings.html'), chrome.open('settings.html')
    run = lambda page, js: page.evaluate('async()=>{%s}' % js)
    for page in (one, two):
        chrome.until(lambda: page.evaluate("!document.getElementById('save').disabled && !!last"))
    check(run(one, "return ['sources','report','sites'].map(id=>document.getElementById(id).childNodes.length)") == [0, 0, 0], 'sections that are closed aren’t drawn')
    run(two, "location.hash='#lists';document.getElementById('customRules').value='||mine.test^';document.getElementById('block').value='mine.test'")
    group = "location.hash='#%s';await new Promise(done=>setTimeout(done,100));return document.querySelector('%s')?.textContent||''"
    check('Ads' in run(two, group % ('lists', '#sources summary')), 'a section is drawn when it opens')
    run(one, "const menu=document.getElementById('language');menu.value='de';menu.dispatchEvent(new Event('change'))")
    chrome.until(lambda: two.evaluate("Lang.code==='de'"))
    time.sleep(.3)
    found = [run(two, group % (pane, where)) for pane, where in (('lists', '#sources summary'), ('filters', '#report summary'), ('sites', '#sites button'))]
    check(DE['Ads'] in found[0] and DE['{n} active'].replace('{n}', '').strip() in found[1] and found[2] == DE['Reset'], f'a language chosen in another tab is in every section, drawn before or not {found}')
    found = run(one, group % ('sites', '#sites button'))
    check(found == DE['Reset'], 'also in the tab where it was chosen')
    # The other tab changes switches, a list and a site.
    run(one, "await run('flag',{key:'badge',value:false});await listAction('drop',{name:'EasyPrivacy'});await run('forget',{site:'news.test'})")
    time.sleep(.3)
    found = run(two, "location.hash='#lists';await new Promise(done=>setTimeout(done,100));return [document.getElementById('customRules').value,document.getElementById('block').value,"
                     "document.getElementById('badge').checked,document.querySelector('[data-list=EasyPrivacy] .switch').checked]")
    check(found == ['||mine.test^', 'mine.test', False, False], f'text that isn’t saved yet stays, and the rest follows the other tab {found}')
    check(not run(two, group % ('sites', '#sites button')), 'a section opened later shows what is saved now')
finish()
