"""Ads in frames are hidden as they are on a page: by the filters for the
frame's own site, when the site in the address bar has hiding on. Films,
sign-ins and everything else in frames stay."""
import io
import json
import time
import wave

from playwright.sync_api import Error

from kit import Chrome, check, finish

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
EXPECTED |= {'sandboxed': NEWS, 'blob': NEWS, 'data': NEWS}
WORDS |= {'sandboxed': 'with srcdoc, sandboxed', 'blob': 'the page made from a blob', 'data': 'at a data: address'}
PAGES['news.test/ahead'] = '<!doctype html><title>Ahead</title><div class="ad-banner">ad</div><iframe id="same" src="/inner"></iframe><iframe id="other" src="https://other.test/inner"></iframe>'
PAGES['off.test/ahead'] = PAGES['news.test/ahead']
FIRST = '<!doctype html><title>First</title><a id="next" href="/ahead">next</a><script type="speculationrules">{"prerender":[{"urls":["/ahead"]}]}</script>'
PAGES['news.test/first'] = PAGES['off.test/first'] = FIRST
COUNT = """{const insert=chrome.scripting.insertCSS.bind(chrome.scripting);self.inserts=[];chrome.scripting.insertCSS=o=>{inserts.push([o.target.documentIds?.[0]||'',o.css.length]);return insert(o);};}
"""

with Chrome(PAGES, storage=SETTINGS, change=lambda name, text: COUNT + text if name == 'background.js' else text) as chrome:
    print('Chrome', chrome.version, flush=True)

    def look(page, path):
        try:
            frame = page.main_frame
            for id in path.split('/') if path else ():
                frame = frame.query_selector('#' + id).content_frame()
            return set(frame.evaluate(LOOK))
        except (Error, AttributeError):
            return None

    def open_page(address):
        page = chrome.tab(address)
        chrome.until(lambda: look(page, 'late-blank') is not None, 5)
        time.sleep(.4)
        return page

    page = open_page('https://news.test/')
    for path, expected in EXPECTED.items():
        chrome.until(lambda: look(page, path) == expected, 3)
        check(look(page, path) == expected, f'on a page, a frame {WORDS[path]} ({sorted(look(page, path) or [])})')
    counts = chrome.worker('return Object.values(inserts.filter(x=>x[0]&&x[1]>9999).reduce((a,[d])=>({...a,[d]:(a[d]||0)+1}),{}))')
    check(counts and set(counts) == {1}, f'each document in a frame gets its stylesheet once ({counts})')

    # A frame that comes while the worker is stopped wakes it.
    chrome.sleep_worker()
    page.evaluate("add('woke','https://other.test/inner?woke')")
    check(chrome.until(lambda: look(page, 'woke') == OTHER, 5), 'a frame added while the worker was stopped')

    page = open_page('https://quiet.test/')
    check('ad-banner' in look(page, '') and 'ad-banner' in look(page, 'empty') and look(page, 'other') == OTHER, 'on a page with a $generichide exception, its own blank frames stay as they are, and frames of another site don’t')
    chrome.worker('inserts.length=0')
    page = open_page('https://off.test/')
    check(all(look(page, path) == ALL for path in ('same', 'other', 'empty', 'outer/deep-news')) and not chrome.worker('return inserts.length'), 'nothing is hidden in any frame on a site set to Off')

    # Chrome can load a page before it is visited.
    for site, wanted in (('news.test', (NEWS, OTHER)), ('off.test', (ALL, None))):
        page = chrome.tab(f'https://{site}/first')
        ahead = chrome.until(lambda: f'https://{site}/ahead' in chrome.hits, 5)
        time.sleep(.5)
        page.click('#next')
        page.wait_for_url(f'https://{site}/ahead')
        chrome.until(lambda: look(page, 'same') == wanted[0], 3)
        print(f"NOTE loaded ahead: {bool(ahead)}, asked for {chrome.hits.count(f'https://{site}/ahead')} times", flush=True)
        check(look(page, 'same') == wanted[0] and (not wanted[1] or look(page, 'other') in (wanted[1], None)), f'frames of a page that Chrome loads ahead: {site}')
        page.close()

    page = chrome.tab('https://news.test/watch')
    player, login = (page.query_selector(id).content_frame() for id in ('#player', '#login'))
    chrome.until(lambda: not player.locator('.ad-banner').is_visible(), 3)
    playing = chrome.until(lambda: player.evaluate('film.currentTime') > .3, 8)
    check(playing and player.locator('.controls').is_visible() and player.locator('#film').is_visible(), 'a film in a frame plays, with its controls')
    check(not player.locator('.ad-banner').is_visible(), 'and the ad box beside it is hidden')
    login.click('#go')
    check(chrome.until(lambda: page.evaluate('window.got'), 3) == 'signed in as nino', 'signing in in a frame works')

    # Many frames: none gets all general styles, which cost much. Fari Guard looks
    # what is there.
    def counted(wanted):
        chrome.until(lambda: page.evaluate(COUNT_FRAMES) == wanted, 10)
        time.sleep(.3)
        return page.evaluate(COUNT_FRAMES)

    # The page itself gets them. Chrome 159 names its document too, so it is left out by name.
    def full():
        return chrome.worker('const tops=(await Promise.all((await chrome.tabs.query({})).map(t=>chrome.webNavigation.getFrame({tabId:t.id,frameId:0}).catch(()=>null)))).map(f=>f?.documentId);'
                             'return inserts.filter(x=>x[0]&&!tops.includes(x[0])&&x[1]>150000).length')

    chrome.worker('inserts.length=0')
    page = chrome.tab('https://news.test/many?100')
    now, all_styles = counted([100, 100, 100]), full()
    check(now == [100, 100, 100], f'a page with 100 frames: all of them hide the general box and the box of their site ({now})')
    check(not all_styles, f'and none of them got all general styles ({all_styles})')
    page.evaluate("document.querySelectorAll('iframe').forEach(f=>f.remove())")
    time.sleep(1)
    chrome.worker('inserts.length=0')
    page.evaluate("add(30,'b')")
    now, all_styles = counted([30, 30, 30]), full()
    check(now == [30, 30, 30] and not all_styles, f'frames that take the place of others are done the same way ({now}, {all_styles})')
    # What comes a moment later, and what has more than one class or ID.
    last = "[...document.querySelectorAll('iframe')].at(-1).contentDocument"
    page.evaluate(last + ".body.insertAdjacentHTML('beforeend','<div class=\"ad-container\">late</div><div data-ad-slot=\"1\" class=\"x1\">slot</div><div class=\"mine\">m</div>')")
    shows = lambda name: page.evaluate("!!" + last + f".querySelector('.{name}').offsetHeight")
    check(chrome.until(lambda: not shows('ad-container'), 5) and not shows('x1') and shows('mine'), 'an ad box that comes a second later is hidden there too')
    chrome.sleep_worker()
    page.evaluate("add(5,'c')")
    now, all_styles = counted([35, 35, 35]), full()
    check(now == [35, 35, 35] and not all_styles, f'and after the worker stopped ({now}, {all_styles})')
    # A frame with 40,000 elements: the look is short, and finds what is near the top.
    page.goto('https://news.test/large')
    top_box = "!!document.querySelector('iframe').contentDocument.querySelector('.ad-banner').offsetHeight"
    check(chrome.until(lambda: not page.evaluate(top_box), 5), 'an ad box in a very large frame is hidden')
    time.sleep(4)
    page.evaluate("document.querySelector('iframe').contentDocument.body.insertAdjacentHTML('afterbegin','<div class=\"ad-container\">late</div>')")
    late = "!document.querySelector('iframe').contentDocument.querySelector('.ad-container').offsetHeight"
    check(chrome.until(lambda: page.evaluate(late), 8), 'also one that comes 4 seconds later')
    chrome.send({'action': 'rules', 'custom': CUSTOM + '\n' + '\n'.join(f'##.big-{i}' for i in range(12000))})
    chrome.worker('inserts.length=0')
    page.goto('https://news.test/many?9')
    now, all_styles = counted([9, 9, 9]), full()
    check(now == [9, 9, 9] and not all_styles, f'with big lists the frames hide the same ({now}, {all_styles})')

    chrome.send({'action': 'flag', 'key': 'cosmetic', 'value': False})
    page = open_page('https://news.test/')
    check(all('ad-banner' in look(page, path) for path in ('', 'same', 'other', 'empty')), 'nothing is hidden with hiding switched off')
finish()
