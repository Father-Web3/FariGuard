"""Ads in frames are hidden as they are on a page: by the filters for the
frame's own site, when the site in the address bar has hiding on. Films,
sign-ins and everything else in frames stay."""
import io
import json
import time
import wave

from selenium.common.exceptions import WebDriverException

from kit import Fox, check, finish

CUSTOM = """other.test##.other-only
news.test##.news-only
@@||calm.test^$elemhide
@@||quiet.test^$generichide
shown.test#@#.ad-banner
news.test##.label:has-text(Sponsored)"""
SETTINGS = {'config': {'auto': False, 'autoDefault': True, 'hidden': {'news.test': ['#picked']}, 'sites': {'off.test': {'mode': 'off', 'types': [], 'rules': {}}}},
            'filters': {'lists': {}, 'custom': CUSTOM, 'dates': {}, 'off': {}, 'links': {}}}
BOX = '<div class="ad-banner">ad</div><p id="story">Story</p><p class="other-only">o</p><p class="news-only">n</p><p id="picked">p</p>'
INNER = '<!doctype html><title>Frame</title>' + BOX
SRCDOC = 'srcdoc="' + BOX.replace('"', '&quot;') + '"'
FRAMES = f'''<iframe id="same" src="/inner"></iframe><iframe id="other" src="https://other.test/inner"></iframe><iframe id="off" src="https://off.test/inner"></iframe>
<iframe id="calm" src="https://calm.test/inner"></iframe><iframe id="quiet" src="https://quiet.test/inner"></iframe><iframe id="shown" src="https://shown.test/inner"></iframe>
<iframe id="empty"></iframe><iframe id="blank" src="about:blank"></iframe><iframe id="written"></iframe><iframe id="srcdoc" {SRCDOC}></iframe>
<iframe id="sandboxed" sandbox="allow-scripts" {SRCDOC}></iframe><iframe id="boxed" sandbox src="https://other.test/inner"></iframe>
<iframe id="outer" src="https://other.test/outer"></iframe><iframe id="moves" src="/moves"></iframe>
<script>
const box={json.dumps(BOX)}, own=id=>document.getElementById(id).contentDocument;
function add(id,src) {{const f=document.createElement('iframe');f.id=id;if(src) f.src=src;document.body.append(f);}}
// Firefox 140 replaces the document of a new blank frame a moment later.
function fill(id) {{own(id).body.innerHTML=box;setTimeout(()=>{{own(id).body.innerHTML=box}},100);}}
fill('empty');fill('blank');
own('written').open();own('written').write('<title>w</title>'+box);own('written').close();
add('blob',URL.createObjectURL(new Blob([box],{{type:'text/html'}})));add('data','data:text/html,'+encodeURIComponent(box));
setTimeout(()=>{{add('late','https://other.test/inner?late');add('late-blank');fill('late-blank');}},600);
</script>'''
PLAYER = '''<!doctype html><title>Player</title><div class="player"><video id="film" src="/film.wav" autoplay muted loop controls></video><div class="controls">Play</div><div class="ad-banner">ad</div></div>'''
SIGN_IN = '''<!doctype html><form onsubmit="parent.postMessage('signed in as '+user.value,'*');return false"><input id="user" value="nino"><button id="go">Sign in</button></form>'''
film = io.BytesIO()
with wave.open(film, 'wb') as w:
    w.setnchannels(1), w.setsampwidth(1), w.setframerate(8000), w.writeframes(b'\x80' * 40000)
MANY = '<!doctype html><title>Many</title><div class="ad-banner">ad</div><script>function add(n,q) {for(let i=0;i<n;i++) {const f=document.createElement("iframe");f.width=60;f.height=20;f.src="/inner?"+q+i;document.body.append(f);}}add(+location.search.slice(1),"a")</script>'
LARGE = INNER + ''.join(f'<div class="c{i}"><span id="s{i}">x</span></div>' for i in range(20000))
# Of the frames on the page: how many hide the general box, how many the box of their site, and how many there are.
COUNT_FRAMES = "[...document.querySelectorAll('iframe')].map(f=>f.contentDocument).filter(d=>d?.querySelector('#story')?.offsetHeight).reduce((n,d)=>[n[0]+!d.querySelector('.ad-banner').offsetHeight,n[1]+!d.querySelector('.news-only').offsetHeight,n[2]+1],[0,0,0])"
PAGES = {'*': lambda r: 404, 'news.test/many': MANY}
for host in ('news.test', 'off.test', 'quiet.test', 'other.test', 'calm.test', 'shown.test'):
    PAGES[host + '/'] = '<!doctype html><title>Page</title><div class="ad-banner">ad</div>' + FRAMES
    PAGES[host + '/inner'] = INNER
PAGES['news.test/large'] = '''<!doctype html><div class="ad-banner">ad</div><iframe src="/huge"></iframe>'''
PAGES['news.test/huge'] = LARGE
PAGES['news.test/moves'] = '<!doctype html><script>setTimeout(()=>{location="https://other.test/inner?moved"},400)</script>' + BOX
# Firefox keeps no page in memory that says no-store.
PAGES['off.test/kept'] = PAGES['shown.test/kept'] = PAGES['news.test/kept'] = (200, {'Content-Type': 'text/html', 'Cache-Control': 'max-age=60'}, '<!doctype html><title>Kept</title><iframe id="same" src="/inner"></iframe>')
PAGES['off.test/moves'] = PAGES['quiet.test/moves'] = PAGES['news.test/moves']
PAGES['other.test/outer'] = INNER + f'<iframe id="deep-blank" {SRCDOC}></iframe><iframe id="deep-news" src="https://news.test/inner?deep"></iframe>'
PAGES['news.test/watch'] = '<!doctype html><title>Watch</title><div class="ad-banner">ad</div><iframe id="player" src="https://player.test/"></iframe><iframe id="login" src="https://accounts.test/"></iframe><script>onmessage=e=>{window.got=e.data}</script>'
PAGES['player.test/'], PAGES['player.test/film.wav'], PAGES['accounts.test/'] = PLAYER, ('audio/wav', film.getvalue()), SIGN_IN

# What each frame still shows. Frames of a site get that site's filters.
PLAIN, OTHER, NEWS, ALL = ({'story', *extra} for extra in (('other-only', 'news-only', 'picked'), ('news-only', 'picked'), ('other-only', 'picked'), ('ad-banner', 'other-only', 'news-only', 'picked')))
EXPECTED = {'same': NEWS, 'other': OTHER, 'off': PLAIN, 'calm': ALL, 'quiet': ALL, 'shown': ALL, 'empty': NEWS, 'blank': NEWS, 'written': NEWS, 'srcdoc': NEWS,
            'boxed': OTHER, 'outer': OTHER, 'moves': OTHER, 'late': OTHER, 'late-blank': NEWS, 'outer/deep-blank': OTHER, 'outer/deep-news': NEWS}
WORDS = {'same': 'of the same site', 'other': 'of another site', 'off': 'of a site set to Off, on a page that isn’t', 'calm': 'of a site with an $elemhide exception stays as it is',
         'quiet': 'of a site with a $generichide exception stays as it is', 'shown': 'of a site with an exception for the box stays as it is', 'empty': 'without an address', 'blank': 'at about:blank',
         'written': 'that the page writes into', 'srcdoc': 'with srcdoc', 'boxed': 'of another site, sandboxed', 'outer': 'that has frames itself', 'moves': 'that went to another site',
         'late': 'of another site, added later', 'late-blank': 'without an address, added later', 'outer/deep-blank': 'with srcdoc inside a frame of another site', 'outer/deep-news': 'of the first site inside a frame of another site'}
LOOK = "[...document.querySelectorAll('body > div, body > p')].filter(e=>e.offsetHeight).map(e=>e.id||e.className)"
# Firefox lets no extension into these.
CLOSED = ('sandboxed', 'blob', 'data')
COUNT = """{const insert=browser.tabs.insertCSS.bind(browser.tabs);window.inserts=[];browser.tabs.insertCSS=(id,o)=>insert(id,o).then(()=>{inserts.push([o.frameId,o.code.length]);});}
"""

with Fox(PAGES, storage=SETTINGS, change=lambda name, text: COUNT + text if name == 'stand-ins.js' else text) as fox:
    print('Firefox', fox.version, flush=True)
    driver = fox.driver

    def look(path):
        driver.switch_to.default_content()
        try:
            for id in path.split('/') if path else ():
                driver.switch_to.frame(driver.find_element('id', id))
            return set(driver.execute_script('return ' + LOOK))
        except WebDriverException:
            return None
        finally:
            driver.switch_to.default_content()

    def open_page(address):
        driver.get(address)
        fox.until(lambda: look('late-blank') is not None and look('moves'), 5)
        time.sleep(.4)

    open_page('https://news.test/')
    for path, expected in EXPECTED.items():
        fox.until(lambda: look(path) == expected, 3)
        check(look(path) == expected, f'on a page, a frame {WORDS[path]} ({sorted(look(path) or [])})')
    for path in CLOSED:
        print(f'NOTE {path}: {sorted(look(path) or [])}', flush=True)
    # None for the two with an exception for all of it, and two for the one that went to another site.
    counts = fox.background('return Object.values(inserts.filter(x=>x[0]&&x[1]>9999).reduce((a,[f])=>({...a,[f]:(a[f]||0)+1}),{}))')
    check(sorted(counts) == [1] * (len(EXPECTED) - 3) + [2], f'each document in a frame gets its stylesheet once ({counts})')

    open_page('https://quiet.test/')
    check('ad-banner' in look('') and 'ad-banner' in look('empty') and look('other') == OTHER, 'on a page with a $generichide exception, its own blank frames stay as they are, and frames of another site don’t')
    fox.background('inserts.length=0')
    open_page('https://off.test/')
    check(all(look(path) == ALL for path in ('same', 'other', 'empty', 'outer/deep-news')) and not fox.background('return inserts.length'), 'nothing is hidden in any frame on a site set to Off')

    # Firefox keeps the page that was left, and reports its frames first on the way back.
    driver.get('https://off.test/kept')
    driver.execute_script("addEventListener('pageshow',e=>{window.kept=e.persisted})")
    driver.get('https://shown.test/kept')
    time.sleep(.3)
    fox.background('inserts.length=0')
    driver.back()
    fox.until(lambda: driver.execute_script('return window.kept'), 3)
    time.sleep(.4)
    check(driver.execute_script('return window.kept') and look('same') == ALL and not fox.background('return inserts.length'), 'nor on the way back to it from a site with hiding on')

    # Frames that come back have their styles, and don't get them twice.
    driver.get('https://news.test/kept')
    fox.until(lambda: 'ad-banner' not in look('same'), 3)
    driver.execute_script("addEventListener('pageshow',e=>{window.kept=e.persisted})")
    driver.get('https://news.test/inner')
    time.sleep(.3)
    fox.background('inserts.length=0')
    driver.back()
    fox.until(lambda: driver.execute_script('return window.kept'), 3)
    time.sleep(.4)
    again = fox.background('return inserts.filter(x=>x[0]).reduce((n,x)=>n+x[1],0)')
    check(driver.execute_script('return window.kept') and look('same') == NEWS and again < 60000, f'on the way back to a page, its frames keep their styles ({again} characters more)')
    driver.execute_script("document.getElementById('same').src='/inner?again'")
    time.sleep(.6)
    check(look('same') == NEWS, 'and get them when they go on to another page')

    driver.get('https://news.test/watch')
    fox.until(lambda: look('player') == set() or True, 1)
    driver.switch_to.frame(driver.find_element('id', 'player'))
    fox.until(lambda: not driver.find_element('css selector', '.ad-banner').is_displayed(), 3)
    playing = fox.until(lambda: driver.execute_script('return film.currentTime') > .3, 8)
    check(playing and driver.find_element('css selector', '.controls').is_displayed() and driver.find_element('id', 'film').is_displayed(), 'a film in a frame plays, with its controls')
    check(not driver.find_element('css selector', '.ad-banner').is_displayed(), 'and the ad box beside it is hidden')
    driver.switch_to.default_content()
    driver.switch_to.frame(driver.find_element('id', 'login'))
    driver.find_element('id', 'go').click()
    driver.switch_to.default_content()
    check(fox.until(lambda: driver.execute_script('return window.got'), 3) == 'signed in as nino', 'signing in in a frame works')

    # Many frames: none gets all general styles, which cost much. Fari Guard looks
    # what is there.
    def counted(wanted):
        fox.until(lambda: driver.execute_script('return ' + COUNT_FRAMES) == wanted, 10)
        time.sleep(.3)
        return driver.execute_script('return ' + COUNT_FRAMES)

    def full():
        return fox.background('return inserts.filter(x=>x[0]&&x[1]>150000).length')

    fox.background('inserts.length=0')
    driver.get('https://news.test/many?100')
    now, all_styles = counted([100, 100, 100]), full()
    check(now == [100, 100, 100], f'a page with 100 frames: all of them hide the general box and the box of their site ({now})')
    check(not all_styles, f'and none of them got all general styles ({all_styles})')
    driver.execute_script("document.querySelectorAll('iframe').forEach(f=>f.remove())")
    time.sleep(1)
    fox.background('inserts.length=0')
    driver.execute_script("add(30,'b')")
    now, all_styles = counted([30, 30, 30]), full()
    check(now == [30, 30, 30] and not all_styles, f'frames that take the place of others are done the same way ({now}, {all_styles})')
    # What comes a moment later, and what has more than one class or ID.
    last = "[...document.querySelectorAll('iframe')].at(-1).contentDocument"
    driver.execute_script(last + ".body.insertAdjacentHTML('beforeend','<div class=\"ad-container\">late</div><div data-ad-slot=\"1\" class=\"x1\">slot</div><div class=\"mine\">m</div>')")
    shows = lambda name: driver.execute_script("return !!" + last + f".querySelector('.{name}').offsetHeight")
    check(fox.until(lambda: not shows('ad-container'), 5) and not shows('x1') and shows('mine'), 'an ad box that comes a second later is hidden there too')
    # A frame with 40,000 elements: the look is short, and finds what is near the top.
    driver.get('https://news.test/large')
    top_box = "return !!document.querySelector('iframe').contentDocument.querySelector('.ad-banner').offsetHeight"
    check(fox.until(lambda: not driver.execute_script(top_box), 5), 'an ad box in a very large frame is hidden')
    time.sleep(4)
    driver.execute_script("document.querySelector('iframe').contentDocument.body.insertAdjacentHTML('afterbegin','<div class=\"ad-container\">late</div>')")
    late = "return !document.querySelector('iframe').contentDocument.querySelector('.ad-container').offsetHeight"
    check(fox.until(lambda: driver.execute_script(late), 8), 'also one that comes 4 seconds later')
    settings = fox.open('settings.html')
    fox.page(settings, f'return browser.runtime.sendMessage({json.dumps({'action': 'rules', 'custom': CUSTOM + '\n' + '\n'.join(f'##.big-{i}' for i in range(12000))})})')
    fox.background('inserts.length=0')
    driver.get('https://news.test/many?9')
    now, all_styles = counted([9, 9, 9]), full()
    check(now == [9, 9, 9] and not all_styles, f'with big lists the frames hide the same ({now}, {all_styles})')

    fox.page(settings, "return browser.runtime.sendMessage({action:'flag',key:'cosmetic',value:false})")
    open_page('https://news.test/')
    check(all('ad-banner' in look(path) for path in ('', 'same', 'other', 'empty')), 'nothing is hidden with hiding switched off')
finish()
