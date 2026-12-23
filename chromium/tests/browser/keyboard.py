"""The keyboard keeps its place in Settings when a list or a site is drawn again,
and the popup's tabs say which one is open."""
from kit import Chrome, check, finish

STORAGE = {'config': {'autoDefault': True, 'auto': False, 'hidden': {'news.test': ['#a', '#b', '#c']}, 'sites': {}}}
WHERE = """const at=document.activeElement;return at===document.body?'nowhere':(at.closest('.list,.row')?.querySelector('b')?.textContent||'')+' '+at.localName+' '+(at.type||'');"""
# Focuses the element and presses it, then waits until Settings has answered.
PRESS = """const wait=ms=>new Promise(done=>setTimeout(done,ms)), status=document.getElementById('status'), e=(%s);
e.focus();status.textContent='';e.click();for(let i=0;i<100 && !status.textContent;i++) await wait(50);await wait(400);"""+WHERE
ROW = "[...document.querySelectorAll('.list')].find(r=>r.querySelector('b').textContent.startsWith('EasyPrivacy')).querySelector('input')"

with Chrome({'news.test/': '<title>News</title><p id=a>a</p><p id=b>b</p><p id=c>c</p>'}, storage=STORAGE) as browser:
    page = browser.open('settings.html#lists')
    browser.until(lambda: page.evaluate("!!document.querySelector('.list input')"))
    page.bring_to_front()
    ask = lambda js: page.evaluate('(async()=>{' + js + '})()')
    check(ask(PRESS % ROW).startswith('EasyPrivacy') and ask('return document.activeElement.type') == 'checkbox', 'after a list is turned off the keyboard is still at its switch')
    check(ask(PRESS % ROW).startswith('EasyPrivacy') and ask('return document.activeElement.type') == 'checkbox', 'also after it is turned on again')
    ask("location.hash='sites';await new Promise(done=>setTimeout(done,300));document.querySelector('#sites details summary').click();await new Promise(done=>setTimeout(done,300));return 1")
    found = ask(PRESS % "document.querySelector('#sites details button')")
    check(found.startswith('news.test') and found.endswith('button submit') and ask('return document.activeElement.closest("details")!==null'), f'after an item is shown again the keyboard is at the next one ({found})')
    popup = browser.open('popup.html')
    tabs = popup.evaluate("""(async()=>{const say=()=>['protect','repair'].map(id=>document.getElementById(id).getAttribute('aria-selected')), first=say();document.getElementById('repair').click();await new Promise(done=>setTimeout(done,200));return [first,say()];})()""")
    check(tabs == [['true', 'false'], ['false', 'true']], f'the open tab of the popup is the selected one ({tabs})')
finish()
