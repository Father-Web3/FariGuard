"""A new install offers the browser's own language once, in the popup and in
Settings. Nothing switches by itself, and nobody who has saved anything before
is asked."""
from kit import Chrome, check, finish

LOOK = '''for(let i=0;i<40 && !document.getElementById('offer');i++) await new Promise(done=>setTimeout(done,25));
const box=document.getElementById('offer');
return {offer:box && [...box.querySelectorAll('b,small,button')].map(e=>e.textContent),lang:document.documentElement.lang,room:document.body.clientHeight,height:document.body.scrollHeight};'''
PRESS = "document.querySelectorAll('#offer button')[%d].click();await new Promise(done=>setTimeout(done,600));"
KA = ['გსურთ Fari Guard ქართულად?', 'Show Fari Guard in this language?', 'ქართული', 'English']


def start(languages, storage=None, change=None):
    return Chrome({'news.test/': '<title>News</title>'}, storage=storage, change=change, args=['--accept-lang=' + languages])


def popup(chrome, js):
    """Opens the popup, runs js in it and closes it."""
    find = "const view=chrome.extension.getViews({type:'popup'})[0];"
    chrome.news.bring_to_front()
    chrome.ask('await chrome.action.openPopup()')
    assert chrome.until(lambda: chrome.ask(find + "return !!view && view.document.getElementById('sitePanel')?.hidden===false")), 'the popup did not open'
    found = chrome.ask(find + 'const document=view.document;' + js)
    chrome.ask(find + 'view?.close()')
    chrome.until(lambda: chrome.ask(find + 'return !view'))
    return found


def begin(chrome):
    chrome.until(lambda: chrome.ask("return (await chrome.storage.local.get('offer')).offer"))
    chrome.news = chrome.tab('http://news.test/')


def settings_page(chrome):
    page = chrome.open('settings.html')
    page.wait_for_function("!document.getElementById('save').disabled")
    return page


look = lambda page: page.evaluate('async()=>{%s}' % LOOK)
saved = lambda chrome: chrome.ask("return (await chrome.storage.local.get('language')).language||''")
with start('ka-GE,en-US') as chrome:
    begin(chrome)
    found = popup(chrome, LOOK)
    check(found['offer'] == KA and found['lang'] == 'en' and not saved(chrome), f'the popup offers the browser’s language, and nothing switches by itself: {found}')
    check(found['height'] <= found['room'], f"and still fits without scrolling ({found['height']} px in {found['room']})")
    found = popup(chrome, LOOK)
    check(found['offer'] == KA, 'it asks again until there is an answer')
    one, two = settings_page(chrome), settings_page(chrome)
    check(look(one)['offer'] == KA and look(two)['offer'] == KA, 'Settings asks too')
    if one.query_selector('#offer'):
        one.evaluate('async()=>{%s}' % (PRESS % 0))
    found = [look(x) for x in (one, two)]
    check(all(x['lang'] == 'ka' and not x['offer'] for x in found) and saved(chrome) == 'ka' and one.input_value('#language') == 'ka', 'a click switches every open Settings page, and the question is gone')
    found = popup(chrome, LOOK)
    check(found['lang'] == 'ka' and not found['offer'], 'the popup follows and doesn’t ask')
with start('de') as chrome:
    begin(chrome)
    popup(chrome, LOOK.replace('return {', "if(!box) return {};" + PRESS % 1 + 'return {'))
    found = popup(chrome, LOOK)
    check(saved(chrome) == 'en' and found['lang'] == 'en' and not found['offer'], 'English is an answer too, and settles it')
for languages, name in (('en-US,ka', 'an English browser'), ('sv-SE', 'a language Fari Guard doesn’t have')):
    with start(languages) as chrome:
        begin(chrome)
        settings = settings_page(chrome)
        found = look(settings)
        check(not found['offer'] and found['lang'] == 'en' and settings.evaluate("localStorage.getItem('language')") == 'en', f'{name}: no question, also later')
with start('ka', {'config': {'autoDefault': True, 'fonts': True}}) as chrome:
    found = look(settings_page(chrome))
    check(not found['offer'] and found['lang'] == 'en', 'someone who has used Fari Guard before isn’t asked')
# The popup or Settings can open before the worker has started for the first time,
# as the kit's own page does.
SLOW = lambda name, text: text.replace('const ready=(async()=>{', 'const ready=(async()=>{await new Promise(done=>setTimeout(done,3000));', 1) if name == 'background.js' else text
with start('ka', change=SLOW) as chrome:
    offered = chrome.until(lambda: chrome.ask("return !!document.getElementById('offer')"), 8)
    kept = chrome.ask("return localStorage.getItem('language')")
    check(offered and not kept, f'Settings that opened before anything was saved asks too: {offered} {kept}')
    check(look(settings_page(chrome))['offer'] == KA, 'and so does the next page')
finish()
