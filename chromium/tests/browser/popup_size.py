"""The toolbar popup on a computer: three columns of profiles, no name cut off
in any language, and no scrolling in English. The state beside the site's name is
never cut off either, also where the profile comes from the site above."""
from kit import Chrome, check, finish

CODES = ['en', 'de', 'es', 'fr', 'ka', 'pl', 'pt-BR', 'ru', 'tr', 'uk', 'zh-CN', 'zh-TW']
# narrow: with 17 px less room, for a scroll bar that takes space.
MEASURE = '''const doc=view.document, m=doc.getElementById('modes'), css=doc.createElement('style');doc.head.append(css);
const look=rule=>{css.textContent=rule;const cut=[], wrapped=[];
  for(const b of m.querySelectorAll('button')) {const r=doc.createRange();r.selectNodeContents(b.lastChild);
    const text=r.getBoundingClientRect(), box=b.getBoundingClientRect(), name=b.textContent.trim();
    const main=doc.querySelector('main'), edge=main.getBoundingClientRect().right-parseFloat(view.getComputedStyle(main).paddingRight);
    if(text.right>box.right-4 || text.bottom>box.bottom-4 || box.right>edge+1) cut.push(name+' '+Math.round(Math.max(text.right-box.right+4,box.right-edge)));
    if(r.getClientRects().length>1) wrapped.push(name);}
  return {columns:view.getComputedStyle(m).gridTemplateColumns.split(' ').length,cut,wrapped,height:doc.body.scrollHeight,room:doc.body.clientHeight,width:doc.body.offsetWidth};};
const out={desktop:look(''),narrow:look('.panel main{padding-right:31px}')};
css.remove();return out;'''


def judge(sizes):
    desktop = {code: s['desktop'] for code, s in sizes.items()}
    check(all(s['columns'] == 3 for s in desktop.values()), f"the desktop popup shows the profiles in three columns (columns: {sorted({s['columns'] for s in desktop.values()})}, width {desktop['en']['width']})")
    check(desktop['en']['height'] <= desktop['en']['room'], f"and fits without scrolling in English ({desktop['en']['height']} px in {desktop['en']['room']})")
    print('     heights:', ', '.join(f"{code} {s['height']}" for code, s in desktop.items()))
    print('     names on two lines:', ', '.join(name for s in desktop.values() for name in s['wrapped']) or 'none')
    cut = {code: s[k]['cut'] for code, s in sizes.items() for k in ('desktop', 'narrow') if s[k]['cut']}
    check(not cut, f'no profile is cut off, also beside a scroll bar ({cut or "none"})')


STATE = '''const e=view.document.getElementById('state');return {cut:e.scrollWidth-e.clientWidth,text:e.textContent,said:e.getAttribute('aria-label'),title:e.title};'''
storage = {'config': {'autoDefault': True, 'auto': False, 'sites': {'example.org': {'mode': 'off', 'types': [], 'clean': False}}}}


with Chrome({'news.test/': '<title>News</title>', 'long-name.example.org/': '<title>Off</title>', 'example.org/': '<title>Off</title>'}, storage=storage) as chrome:
    page = chrome.tab('http://news.test/')
    sizes = {}
    find = "const view=chrome.extension.getViews({type:'popup'})[0];"
    for code in CODES:
        chrome.ask(f"await chrome.storage.local.set({{language:'{code}'}});localStorage.setItem('language','{code}')")
        page.bring_to_front()
        chrome.ask('await chrome.action.openPopup()')
        ready = find + "return !!view && view.document.getElementById('sitePanel')?.hidden===false"
        assert chrome.until(lambda: chrome.ask(ready)), 'the popup did not open'
        sizes[code] = chrome.ask(find + MEASURE)
        chrome.ask(find + 'view.close()')
        chrome.until(lambda: chrome.ask(find + 'return !view'))
    judge(sizes)
    for name, whole in (('example.org', False), ('long-name.example.org', True)):
        page.goto(f'http://{name}/')
        states = {}
        for code in CODES:
            chrome.ask(f"await chrome.storage.local.set({{language:'{code}'}});localStorage.setItem('language','{code}')")
            page.bring_to_front()
            chrome.ask('await chrome.action.openPopup()')
            assert chrome.until(lambda: chrome.ask(ready)), 'the popup did not open'
            states[code] = chrome.ask(find + STATE)
            chrome.ask(find + 'view.close()')
            chrome.until(lambda: chrome.ask(find + 'return !view'))
        cut = {code: s['text'] for code, s in states.items() if s['cut'] > 0}
        check(not cut, f'the state of {name} is not cut off in any language ({cut or states["en"]["text"]})')
        if whole:
            check(all('example.org' in s['title'] and s['said'] == s['title'] for s in states.values()), f'and says where Off was set, to a pointer and a screen reader ({states["en"]["title"]})')
finish()
