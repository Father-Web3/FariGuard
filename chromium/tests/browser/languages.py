"""The last language chosen is the one that stays, saved and on every open page,
also when choices follow each other faster than a language file loads."""
import json
import time

from kit import Chrome, check, finish


# Reading a language file takes 200 ms, as on a slow computer.
def slow(name, text):
    return text.replace("fetch('language-'", "(async file=>{await new Promise(done=>setTimeout(done,200));return fetch(file);})('language-'") if name == 'lang.js' else text


# Chooses languages in the menu, each at its own time.
CHOOSE = '''await Promise.all(%s.map(async([at,code])=>{await new Promise(done=>setTimeout(done,at-Date.now()));
  const menu=document.getElementById('language');menu.value=code;menu.dispatchEvent(new Event('change'));}));return 1;'''
STATE = "return [document.documentElement.lang,document.getElementById('language').value,localStorage.getItem('language')]"


def trial(what, last, saved, pages):
    time.sleep(1.5)
    now, shown = saved(), [state for state in pages()]
    check(now == last and all(state == [last] * 3 for state in shown),
          f'{what} (saved {now}; page, menu and next page: {", ".join("/".join(map(str, state)) for state in shown)})')


with Chrome({}, change=slow, args=['--disable-background-timer-throttling', '--disable-renderer-backgrounding']) as chrome:
    def settings():
        page = chrome.open('settings.html')
        chrome.until(lambda: page.evaluate("!document.getElementById('save').disabled"))
        return page

    one, two = settings(), settings()
    time.sleep(1.5)
    saved = lambda: chrome.ask("return (await chrome.storage.local.get('language')).language||'en'")
    pages = lambda: [page.evaluate('()=>{' + STATE + '}') for page in (one, two)]

    def choose(first, second=()):
        """Choices as [ms from now, language], in the first tab and in the second."""
        start = time.time() * 1000 + 300
        at = lambda choices: json.dumps([[start + ms, code] for ms, code in choices])
        two.evaluate(f"()=>{{(async()=>{{{CHOOSE % at(second)}}})()}}")
        one.evaluate(f"async()=>{{{CHOOSE % at(first)}}}")

    choose([[0, 'ka']])
    trial('one choice stays', 'ka', saved, pages)
    choose([[0, 'de'], [60, 'en']])
    trial('English chosen right after German stays', 'en', saved, pages)
    choose([[0, 'uk'], [60, 'ru'], [120, 'en']])
    trial('the last of three quick choices stays', 'en', saved, pages)
    choose([[0, 'ka']], [[60, 'en']])
    trial('the last choice in two tabs stays', 'en', saved, pages)
    choose([[0, 'ru']], [[0, 'uk']])
    time.sleep(1.5)
    now, shown = saved(), pages()
    check(now in ('ru', 'uk') and all(state == [now] * 3 for state in shown), f'two tabs that choose at the same moment agree (saved {now}; {shown})')
    one.evaluate('()=>{document.getElementById("customRules").value="||mine.test^";document.getElementById("block").value="mine.test"}')
    choose([[0, 'de']])
    choose([], [[0, 'ka']])
    time.sleep(1.5)
    kept = one.evaluate('()=>{return document.getElementById("customRules").value+" "+document.getElementById("block").value}')
    check(kept == '||mine.test^ mine.test' and saved() == 'ka', f'text that isn’t saved yet stays when the language changes, here or in another tab ({kept})')
finish()
