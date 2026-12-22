"""Whatever goes wrong, the message is in the language in use: without a
connection, with a list that can't be read, with a mistake in My filters and
when the browser can't save or read the settings."""
import re
import time

from kit import Fox, check, finish

# What each step's answer is, from the lists' servers.
HOST = 'lists.test'
BROKEN = {f'{HOST}/offline.txt': None,
          f'{HOST}/slow.txt': lambda request: time.sleep(4) or 404,
          f'{HOST}/damaged.txt': (200, {'Content-Encoding': 'gzip'}, b'not really compressed'),
          f'{HOST}/binary.txt': ('text/plain', b'||ads.test^\n\xff\xfe\xff\n'),
          '*': None}
FILTERS = {'conditions nested too deep': '!#if env_firefox\\n' * 17, 'an else alone': '!#else', 'an endif alone': '!#endif',
           'elif': '!#elif env_firefox', 'an open condition': '!#if env_firefox\\n||ads.test^'}

# Runs a step in Settings and returns what the page then says.
STEP = '''const line=document.getElementById('status');line.textContent='';%s;
for(let i=0;i<80 && (!line.textContent || line.textContent.endsWith('…'));i++) await new Promise(done=>setTimeout(done,100));
return line.textContent;'''
LINK = "document.getElementById('linkUrl').value='https://" + HOST + "/%s.txt';document.getElementById('addLink').click()"
SAVE = "document.getElementById('customRules').value='%s';document.getElementById('saveRules').click()"

# Names and code that every language writes like this.
SAME = re.compile(r'Fari (?:Guard|List)|HaGeZi Light|EasyList|EasyPrivacy|HTTPS|https://\S*|!#\w+|\bMB\b')


def translated(said, step):
    # What the browser says itself comes after a sentence of ours.
    ours = re.sub(r': (?:An unexpected error occurred|IO error: disk full)\.$', '', said or '')
    english = re.findall('[A-Za-z]{3,}', SAME.sub('', ours))
    check(said and not english, f'{step} is answered in Georgian (says: “{said}”)')


def settings_steps(step):
    """step(js) runs a step in an open Settings page in Georgian."""
    translated(step("document.getElementById('update').click()"), 'checking for updates offline')
    translated(step("listAction('fetchList',{name:'EasyList'})"), 'updating a list offline')
    for name, what in (('offline', 'adding a list offline'), ('slow', 'adding a list that takes too long'),
                       ('damaged', 'adding a damaged list'), ('binary', 'adding a list that isn’t text')):
        translated(step(LINK % name), what)
    for what, text in FILTERS.items():
        translated(step(SAVE % text), f'saving filters with {what}')
# The background page's saves fail while `full` is set. A download may take a
# second instead of thirty.
FAIL = '''globalThis.full=false;{const area=browser.storage.local, set=area.set.bind(area);
area.set=async data=>{if(full) throw Error('An unexpected error occurred');return set(data);};}
'''
UNREAD = '''{const area=browser.storage.local, get=area.get.bind(area);
area.get=async keys=>{if([].concat(keys).includes('config')) throw Error('An unexpected error occurred');return get(keys);};}
'''
storage = {'language': 'ka'}


def change(first):
    return lambda name, text: first + text if name == 'background.js' else text.replace('timeout(30000)', 'timeout(1000)') if name == 'feeds.js' else text


with Fox({'news.test/': '<h1>News</h1>', **BROKEN}, change=change(FAIL), storage=storage) as fox:
    settings = fox.open('settings.html')
    fox.until(lambda: fox.page(settings, "return document.documentElement.lang==='ka' && !document.getElementById('save').disabled"))
    time.sleep(1.5)  # the page may load again once, for the saved language
    settings = [name for name in fox.known if name.startswith('settings')][-1]
    settings_steps(lambda js: fox.page(settings, STEP % js, timeout=20))
    fox.background('full=true')
    translated(fox.page(settings, STEP % "document.getElementById('badge').click()", timeout=20), 'a switch that can’t be saved')
    fox.background('full=false')

with Fox({'news.test/': '<h1>News</h1>', **BROKEN}, change=change(UNREAD), storage=storage) as fox:
    fox.driver.get('http://news.test/')
    fox.background("localStorage.setItem('language','ka')")
    popup = fox.open('popup.html', active=False)
    fox.until(lambda: fox.page(popup, "return !document.getElementById('sitePanel').hidden"))
    translated(fox.page(popup, '''document.getElementById('apply').click();const line=document.getElementById('status');
        for(let i=0;i<5 && !line.textContent;i++) await new Promise(done=>setTimeout(done,1000));return line.textContent;'''), 'a change while the settings can’t be read')
finish()
