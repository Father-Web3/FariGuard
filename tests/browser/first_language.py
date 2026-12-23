"""A new install offers the browser's own language once, in the popup and in
Settings. Nothing switches by itself, and nobody who has saved anything before
is asked."""
from kit import Fox, check, finish

LOOK = '''for(let i=0;i<40 && !document.getElementById('offer');i++) await new Promise(done=>setTimeout(done,25));
const box=document.getElementById('offer');
return {offer:box && [...box.querySelectorAll('b,small,button')].map(e=>e.textContent),lang:document.documentElement.lang,room:document.body.clientHeight,height:document.body.scrollHeight};'''
PRESS = "document.querySelectorAll('#offer button')[%d].click();await new Promise(done=>setTimeout(done,600));"
KA = ['გსურთ Fari Guard ქართულად?', 'Show Fari Guard in this language?', 'ქართული', 'English']


def start(languages, storage=None):
    return Fox({'news.test/': '<title>News</title>'}, storage=storage, prefs={'intl.accept_languages': languages, 'extensions.openPopupWithoutUserGesture.enabled': True,
        'dom.min_background_timeout_value': 10, 'dom.min_background_timeout_value_without_budget_throttling': 10})


def popup(fox, js):
    """Opens the popup, runs js in it and closes it."""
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


saved = lambda fox: fox.background("return (await browser.storage.local.get('language')).language||''")
with start('ka-GE,en-US') as fox:
    fox.driver.get('http://news.test/')
    found = popup(fox, LOOK)
    check(found['offer'] == KA and found['lang'] == 'en' and not saved(fox), f'the popup offers the browser’s language, and nothing switches by itself: {found}')
    check(found['height'] <= found['room'], f"and still fits without scrolling ({found['height']} px in {found['room']})")
    found = popup(fox, LOOK)
    check(found['offer'] == KA, 'it asks again until there is an answer')
    one, two = fox.open('settings.html', active=False), fox.open('settings.html', active=False)
    check(fox.page(one, LOOK)['offer'] == KA and fox.page(two, LOOK)['offer'] == KA, 'Settings asks too')
    if fox.page(one, "return !!document.getElementById('offer')"):
        fox.page(one, PRESS % 0)
    found = [fox.page(x, LOOK) for x in (one, two)]
    check(all(x['lang'] == 'ka' and not x['offer'] for x in found) and saved(fox) == 'ka' and fox.page(one, "return document.getElementById('language').value") == 'ka', 'a click switches every open Settings page, and the question is gone')
    found = popup(fox, LOOK)
    check(found['lang'] == 'ka' and not found['offer'], 'the popup follows and doesn’t ask')
with start('de') as fox:
    fox.driver.get('http://news.test/')
    popup(fox, LOOK.replace('return {', "if(!box) return {};" + PRESS % 1 + 'return {'))
    found = popup(fox, LOOK)
    check(saved(fox) == 'en' and found['lang'] == 'en' and not found['offer'], 'English is an answer too, and settles it')
for languages, name in (('en-US,ka', 'an English browser'), ('sv-SE', 'a language Fari Guard doesn’t have')):
    with start(languages) as fox:
        settings = fox.open('settings.html', active=False)
        found = fox.page(settings, LOOK)
        check(not found['offer'] and found['lang'] == 'en' and fox.page(settings, "return localStorage.getItem('language')") == 'en', f'{name}: no question, also later')
with start('ka', {'config': {'autoDefault': True, 'fonts': True}}) as fox:
    found = fox.page(fox.open('settings.html', active=False), LOOK)
    check(not found['offer'] and found['lang'] == 'en', 'someone who has used Fari Guard before isn’t asked')
# The popup or Settings can open in the moment of the install, before the
# background has saved that there is a question.
with start('ka') as fox:
    fox.background("await browser.storage.local.remove('offer')")
    settings = fox.open('settings.html', active=False)
    early = fox.page(settings, "return [(await browser.storage.local.get('offer')).offer||null,localStorage.getItem('language')]")
    fox.background("await browser.storage.local.set({offer:true})")
    found = fox.page(settings, "for(let i=0;i<30 && !document.getElementById('offer');i++) await new Promise(done=>setTimeout(done,100));" + LOOK)
    check(early == [None, None] and found['offer'] == KA, f'Settings that opened before anything was saved asks too: {early} {found["offer"]}')
    check(fox.page(fox.open('settings.html', active=False), LOOK)['offer'] == KA, 'and so does the next page')
finish()
