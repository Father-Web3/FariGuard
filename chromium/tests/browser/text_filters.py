"""Filters that look at text go on working on a page that changes: also after
events the page makes itself, and when the person comes back to it."""
from kit import Chrome, check, finish

PAGE = """<!doctype html><title>Feed</title><body><p class=label>Sponsored</p><script>
const add=()=>{const p=document.createElement('p');p.className='label';p.textContent='Sponsored';document.body.append(p);return p;};
// Tells the server whether a label added now is hidden a moment later.
var tell=(name,ms=1500)=>{const p=add();setTimeout(()=>fetch('/'+name+'?'+getComputedStyle(p).display),ms);};
addEventListener('pageshow',e=>{if(e.persisted) tell('back');});
</script>"""
PAGES = {'feed.test/': (200, {'Content-Type': 'text/html', 'Cache-Control': 'max-age=60'}, PAGE), 'feed.test/*': 'ok', 'other.test/': '<title>Other</title>other'}
STORAGE = {'filters': {'lists': {}, 'custom': 'feed.test##.label:has-text(Sponsored)', 'dates': {}, 'off': {}, 'links': {}}}


with Chrome(PAGES, storage=STORAGE, without=['--disable-back-forward-cache']) as chrome:
    def answer(name):
        chrome.until(lambda: any(f'feed.test/{name}?' in hit for hit in chrome.hits), 6)
        return next((hit.split('?')[1] for hit in chrome.hits if f'feed.test/{name}?' in hit), 'no answer')

    page = chrome.tab('https://feed.test/')
    page.evaluate("tell('first')")
    page.wait_for_timeout(1600)
    check(answer('first') == 'none', f'a label the page adds is hidden ({answer("first")})')
    page.evaluate("for(const type of ['pagehide','pageshow']) dispatchEvent(new Event(type));dispatchEvent(new Event('pagehide'));tell('own')")
    page.wait_for_timeout(1600)
    check(answer('own') == 'none', f'and one it adds after a pagehide event of its own ({answer("own")})')
    page.goto('https://other.test/')
    page.evaluate('()=>{setTimeout(()=>history.back(),50)}')
    page.wait_for_timeout(500)
    check(answer('back') == 'none', f'and one it adds after the person comes back to it ({answer("back")})')
finish()
