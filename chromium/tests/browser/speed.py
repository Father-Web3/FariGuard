"""A list with slow hiding filters must not slow pages down, and one with slow
network filters must not slow down pages, pop-ups or Fix this site.

Every number is compared with the same page without the list, on the same
machine. No test here uses more than 4,000 slow hiding filters: far more than
that can use up all the memory."""
import json
import time

from kit import Chrome, check, finish

AD = '<div class="ad-banner">ad</div><div class="promo-box">promo</div><div class="offer">offer</div><section><b class="sponsor-label">s</b></section>'
# Longest time the page stood still, and when the filters were in force.
CLOCK = '''<!doctype html><title>news</title><script>
var last=performance.now(), longest=0, inForce=0;
(function tick() {
  const ad=document.querySelector('.ad-banner');
  if(!inForce && ad && document.readyState!=='loading' && document.body.offsetHeight && getComputedStyle(ad).display==='none') inForce=performance.now();
  const t=performance.now();longest=Math.max(longest,t-last);last=t;setTimeout(tick,0);
})();
</script><body>''' + AD
BOXES = CLOCK + ''.join(f'<div class="box"><span>text {i}</span></div>' for i in range(1500))
ARTICLE = CLOCK + '<div>' * 30 + ''.join(f'<div class="box"><p>{"some words in an article " * 8}{i}</p></div>' for i in range(1500)) + '</div>' * 30
QUERY = '&'.join(f'size{i}=value{i * 7}' for i in range(80))
GIF = ('image/gif', b'GIF89a\x01\x00\x01\x00\x80\x00\x00\x00\x00\x00\xff\xff\xff!\xf9\x04\x01\x00\x00\x00\x00,\x00\x00\x00\x00\x01\x00\x01\x00\x00\x02\x02D\x01\x00;')
pages = {'news.test/boxes': BOXES, 'news.test/article': ARTICLE, 'pics.shop.com/*': GIF, 'ads.adnxs.com/*': '<title>ad</title>',
         'news.test/pictures': '<!doctype html>' + ''.join(f'<img src="https://pics.shop.com/garden/photo-{i}.gif?{QUERY}">' for i in range(60)),
         'news.test/blocked': '<!doctype html>' + ''.join(f'<script src="https://ads{i}.adnxs.com/a.js?{QUERY}"></script>' for i in range(15))}


def filters(count, line):
    return '\n'.join(line(i) for i in range(1, count + 1))


with Chrome(pages) as chrome:
    chrome.context.set_default_timeout(60000)

    def use(text):
        chrome.send({'action': 'removeLink', 'name': 'Link1'})
        if text:
            pages['lists.test/filters.txt'] = ('text/plain', '! Title: Test list\n' + text + '\n')
            return chrome.send({'action': 'addLink', 'url': 'https://lists.test/filters.txt'}).get('error')

    def best(run, limit):
        """Tries again when another program may have been in the way."""
        found = None
        for _ in range(3):
            took = run()
            found = took if found is None else min(found, took)
            if limit and (found <= limit or found > limit * 3):
                break
        return found

    without = {}

    def quick(label, name, run):
        """In milliseconds."""
        limit = without[name] * 4 + 500
        took = best(run, limit)
        check(took <= limit, f'{label} ({took:.0f} ms, without the list {without[name]:.0f})')

    def opened(path):
        page = chrome.tab('https://news.test/' + path)
        page.wait_for_function('window.inForce')
        page.wait_for_timeout(200)
        return page

    def show():
        page = opened('boxes')
        took = page.evaluate('Math.max(longest,inForce)')
        page.close()
        return took

    def later():
        """The longest stop during small changes in a long article."""
        page = opened('article')
        took = page.evaluate('''()=>new Promise(done=>{const boxes=document.querySelectorAll('.box');longest=0;last=performance.now();let i=0;(function next() {
          if(i===4) return done(longest);
          boxes[i++*70].append(document.createElement('i'));setTimeout(next,400);})();})''')
        page.close()
        return took

    def pictures():
        start = time.time()
        page = chrome.tab('https://news.test/pictures')
        took = (time.time() - start) * 1000
        shown = page.evaluate('[...document.images].filter(i=>i.naturalWidth).length')
        page.close()
        if shown != 60:
            raise RuntimeError(f'{shown} of 60 pictures loaded')
        return took

    tab = "const [tab]=(await chrome.tabs.query({})).filter(t=>(t.url||'').startsWith('https://news.test/blocked'));const ask=action=>chrome.runtime.sendMessage({action,id:tab.id,site:'news.test'});"

    def search():
        page = chrome.tab('https://news.test/blocked')
        chrome.until(lambda: chrome.ask(tab + "return (await ask('read')).blocked>=15"))
        took, named = chrome.ask(tab + "const t=performance.now(), {rows}=await ask('explain');return [performance.now()-t,rows.filter(r=>r.by.length).length]")
        page.close()
        if named != 15:
            raise RuntimeError(f'{named} of 15 blocked requests explained')
        return took

    def popup():
        page = chrome.tab('https://news.test/blocked')
        start = time.time()
        # Not at once: Chrome 145 may never answer when its page loses the front meanwhile.
        page.evaluate('u=>{setTimeout(()=>window.open(u));}', 'https://ads.adnxs.com/pop?' + QUERY)
        closed = chrome.until(lambda: chrome.ask(tab + "return (await ask('read')).popups"), 20, .02)
        took = (time.time() - start) * 1000
        page.close()
        return took if closed else 99999

    use(None)
    for name, run in (('show', show), ('later', later), ('pictures', pictures), ('search', search), ('popup', popup)):
        run()
        without[name] = best(run, 0)

    use(filters(4000, lambda i: f'##div:has(* * * * [data-n{i}])'))
    quick('4,000 :has() filters: the page opens', 'show', show)
    use(filters(4000, lambda i: f'news.test##div:has(* * * * [data-n{i}])'))
    quick('4,000 :has() filters for this site: the page opens', 'show', show)
    use(filters(700, lambda i: f'##[data-n{i}] ~ div'))
    quick('700 ~ filters: the page opens', 'show', show)
    use(filters(40000, lambda i: f'##div[class*="n{i}"]'))
    quick('40,000 filters for part of a class: the page opens', 'show', show)
    use('news.test##.offer:has-text(offer)\n' + filters(23, lambda i: f'news.test##div:has(div:contains(word{i}))'))
    page = opened('boxes')
    check(chrome.until(lambda: page.evaluate("!document.querySelector('.offer').getClientRects().length"), 10), 'Text filters work')
    page.close()
    quick('23 text filters: small changes in a long article', 'later', later)

    use(filters(28000, lambda i: f'https://*^^^^*$image,domain=~a{i}.ge'))
    quick('28,000 filters with an address start and separators: 60 pictures', 'pictures', pictures)
    use(filters(28000, lambda i: f'@@https://*^^^^*$script,domain=~a{i}.ge'))
    quick('Fix this site: names 15 blocked requests beside such exceptions', 'search', search)
    use(filters(100000, lambda i: f'https://*^^^^*$popup,domain=~a{i}.ge'))
    quick('A pop-up closes at once beside 100,000 such pop-up filters', 'popup', popup)

    # What must stay: ordinary filters in such a list, and more of them than all
    # the lists in Settings have together.
    gone = '''()=>['.promo-box','.offer','.sponsor-label'].filter(s=>document.querySelector(s).getClientRects().length>0)'''
    # A list keeps its first :has() filters.
    ordinary = '##section:has(> .sponsor-label)\n%s\n##.promo-box\nnews.test##.offer'
    for name, slow in (('beside 4,000 slow ones', filters(4000, lambda i: f'##div:has(* * * * [data-n{i}])')),
                       ('after 60,000 others', filters(60000, lambda i: f'##.n{i}ab') + '\n' + filters(400, lambda i: f'news.test##.m{i}ab')
                        + '\n' + filters(80, lambda i: f'news.test##.k{i}ab:has(> a[href*="/k{i}/"])'))):
        said = use(ordinary % slow)
        page = chrome.tab('https://news.test/boxes')
        chrome.until(lambda: not page.evaluate(gone), 10)
        left = page.evaluate(gone)
        page.close()
        check(not said and not left, f'Ordinary hiding filters work {name} {said or json.dumps(left) if said or left else ""}'.rstrip())
finish()
