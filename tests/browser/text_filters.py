"""Filters that look at text go on working on a page that changes: also after
events the page makes itself, and when the person comes back to it."""
from kit import Fox, check, finish

PAGE = """<!doctype html><title>Feed</title><body><p class=label>Sponsored</p><script>
const add=()=>{const p=document.createElement('p');p.className='label';p.textContent='Sponsored';document.body.append(p);return p;};
// Tells the server whether a label added now is hidden a moment later.
var tell=(name,ms=1500)=>{const p=add();setTimeout(()=>fetch('/'+name+'?'+getComputedStyle(p).display),ms);};
addEventListener('pageshow',e=>{if(e.persisted) tell('back');});
</script>"""
PAGES = {'feed.test/': (200, {'Content-Type': 'text/html', 'Cache-Control': 'max-age=60'}, PAGE), 'feed.test/*': 'ok', 'other.test/': '<title>Other</title>other'}
STORAGE = {'filters': {'lists': {}, 'custom': 'feed.test##.label:has-text(Sponsored)', 'dates': {}, 'off': {}, 'links': {}}}


with Fox(PAGES, storage=STORAGE) as fox:
    def answer(name):
        fox.until(lambda: any(f'feed.test/{name}?' in hit for hit in fox.hits), 6)
        return next((hit.split('?')[1] for hit in fox.hits if f'feed.test/{name}?' in hit), 'no answer')

    driver = fox.driver
    fox.background('return 1')
    driver.get('https://feed.test/')
    driver.execute_script("tell('first')")
    check(answer('first') == 'none', f'a label the page adds is hidden ({answer("first")})')
    driver.execute_script("for(const type of ['pagehide','pageshow']) dispatchEvent(new Event(type));dispatchEvent(new Event('pagehide'));tell('own')")
    check(answer('own') == 'none', f'and one it adds after a pagehide event of its own ({answer("own")})')
    driver.get('https://other.test/')
    driver.back()
    check(answer('back') == 'none', f'and one it adds after the person comes back to it ({answer("back")})')
finish()
