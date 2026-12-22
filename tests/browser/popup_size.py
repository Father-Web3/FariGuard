"""The toolbar popup on a computer: three columns of profiles, no name cut off
in any language, and no scrolling in English. Phones have two columns."""
from kit import Fox, check, finish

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
doc.body.classList.add('mobile');out.phone=look('');doc.body.classList.remove('mobile');css.remove();return out;'''


def judge(sizes):
    desktop = {code: s['desktop'] for code, s in sizes.items()}
    check(all(s['columns'] == 3 for s in desktop.values()), f"the desktop popup shows the profiles in three columns (columns: {sorted({s['columns'] for s in desktop.values()})}, width {desktop['en']['width']})")
    check(desktop['en']['height'] <= desktop['en']['room'], f"and fits without scrolling in English ({desktop['en']['height']} px in {desktop['en']['room']})")
    print('     heights:', ', '.join(f"{code} {s['height']}" for code, s in desktop.items()))
    print('     names on two lines:', ', '.join(name for s in desktop.values() for name in s['wrapped']) or 'none')
    cut = {code: s[k]['cut'] for code, s in sizes.items() for k in ('desktop', 'narrow') if s[k]['cut']}
    check(not cut, f'no profile is cut off, also beside a scroll bar ({cut or "none"})')
    check(all(s['phone']['columns'] == 2 for s in sizes.values()), 'phones keep two columns')


with Fox({'news.test/': '<title>News</title>'}, prefs={'extensions.openPopupWithoutUserGesture.enabled': True}) as fox:
    fox.driver.get('http://news.test/')
    sizes = {}
    for code in CODES:
        fox.background(f"await browser.storage.local.set({{language:'{code}'}});localStorage.setItem('language','{code}')")
        before = len(fox.known)
        fox.background('await browser.browserAction.openPopup()')
        assert fox.until(lambda: len(fox.known) > before), 'the popup did not open'
        popup = fox.known[-1]
        fox.until(lambda: fox.page(popup, "return !document.getElementById('sitePanel').hidden"))
        sizes[code] = fox.page(popup, 'const view=window;' + MEASURE)
        try:
            fox.page(popup, 'window.close()', timeout=0.5)
        except TimeoutError:
            pass
    judge(sizes)
finish()
