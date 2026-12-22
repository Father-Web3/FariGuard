"""The last language chosen is the one that stays, saved and on every open page,
also when choices follow each other faster than a language file loads."""
import json
import time

from kit import Fox, check, finish


# Reading a language file takes 200 ms, as on a slow computer.
def slow(name, text):
    return text.replace("fetch('language-'", "(async file=>{await new Promise(done=>setTimeout(done,200));return fetch(file);})('language-'") if name == 'lang.js' else text


# Chooses languages in the menu, each at its own time. Timers in a tab behind
# another can be late, so messages count the last moments.
CHOOSE = '''const {port1,port2}=new MessageChannel(), beat=()=>new Promise(done=>{port1.addEventListener('message',done,{once:true});port2.postMessage(0);});
port1.start();
await Promise.all(%s.map(async([at,code])=>{await new Promise(done=>setTimeout(done,at-Date.now()-300));
  while(Date.now()<at) await beat();
  const menu=document.getElementById('language');menu.value=code;menu.dispatchEvent(new Event('change'));}));return 1;'''
STATE = "return [document.documentElement.lang,document.getElementById('language').value,localStorage.getItem('language')]"


def trial(what, last, saved, pages):
    time.sleep(1.5)
    now, shown = saved(), [state for state in pages()]
    check(now == last and all(state == [last] * 3 for state in shown),
          f'{what} (saved {now}; page, menu and next page: {", ".join("/".join(map(str, state)) for state in shown)})')


with Fox({}, change=slow, prefs={'dom.min_background_timeout_value': 1, 'dom.min_background_timeout_value_without_budget_throttling': 1}) as fox:
    def settings():
        name = fox.open('settings.html', active=False)
        fox.until(lambda: fox.page(name, "return !document.getElementById('save').disabled"))
        return name

    one, two = settings(), settings()
    time.sleep(1.5)
    saved = lambda: fox.background("return (await browser.storage.local.get('language')).language||'en'")
    pages = lambda: [fox.page(name, STATE) for name in (one, two)]

    def choose(first, second=()):
        """Choices as [ms from now, language], in the first tab and in the second."""
        start = time.time() * 1000 + 700
        at = lambda choices: json.dumps([[start + ms, code] for ms, code in choices])
        fox.page(two, f"(async()=>{{{CHOOSE % at(second)}}})();return 1")
        fox.page(one, CHOOSE % at(first))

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
    fox.page(one, 'document.getElementById("customRules").value="||mine.test^";document.getElementById("block").value="mine.test"')
    choose([[0, 'de']])
    choose([], [[0, 'ka']])
    time.sleep(1.5)
    kept = fox.page(one, 'return document.getElementById("customRules").value+" "+document.getElementById("block").value')
    check(kept == '||mine.test^ mine.test' and saved() == 'ka', f'text that isn’t saved yet stays when the language changes, here or in another tab ({kept})')
finish()
