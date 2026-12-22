"""A list with slow hiding filters must not slow pages down.

Every number is compared with the same page without the list, on the same
machine. No test here uses more than 4,000 slow filters: far more than that can
use up all the memory."""
import time

from kit import Fox, check, finish

LIST = 'https://lists.test/filters.txt'
AD = '<div class="ad-banner">ad</div><div class="promo-box">promo</div><div class="offer">offer</div><section><b class="sponsor-label">s</b></section>'
# Longest time the page stood still, and when the filters were in force:
# Firefox can add them a moment after the page has loaded.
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
pages = {'news.test/boxes': BOXES, 'news.test/article': ARTICLE}


def filters(count, line):
    return '\n'.join(line(i) for i in range(1, count + 1))


with Fox(pages, prefs={'privacy.reduceTimerPrecision': False, 'dom.max_script_run_time': 0}) as fox:
    driver = fox.driver
    driver.set_script_timeout(60)
    settings = fox.open('settings.html')
    driver.switch_to.window(driver.window_handles[0])

    def use(text):
        fox.page(settings, "await browser.runtime.sendMessage({action:'removeLink',name:'Link1'});")
        if text:
            pages['lists.test/filters.txt'] = ('text/plain', '! Title: Test list\n' + text + '\n')
            return fox.page(settings, f"const r=await browser.runtime.sendMessage({{action:'addLink',url:'{LIST}'}});return r.error||'';", 60)

    def measure(path, js, limit=0):
        """In milliseconds. Tries again when another program may have been in the way."""
        best = None
        for _ in range(3):
            driver.get('https://news.test/' + path)
            fox.until(lambda: driver.execute_script('return window.inForce'), 20)
            time.sleep(.2)
            took = driver.execute_async_script('const done=arguments[0], look=()=>document.body.offsetHeight, boxes=document.querySelectorAll(".box");look();' + js)
            best = took if best is None else min(best, took)
            if limit and (best <= limit or best > limit * 3):
                break
        return best

    show = 'done(Math.max(window.longest,window.inForce));'
    add = 'const s=performance.now();for(let i=0;i<20;i++) {const e=document.createElement("i");e.textContent="new";boxes[i*70].append(e);look();}done(performance.now()-s);'
    remove = 'const s=performance.now();for(let i=0;i<8;i++) {boxes[i*70+1].remove();look();}done(performance.now()-s);'
    remove_two = remove.replace('i<8', 'i<2')
    later = '''window.longest=0;window.last=performance.now();let i=0;(function next() {
      if(i===4) return done(window.longest);
      boxes[i++*70].append(document.createElement("i"));setTimeout(next,400);})();'''
    use(None)
    without = {(path, js): measure(path, js) for path, js in
               (('boxes', show), ('boxes', add), ('boxes', remove), ('boxes', remove_two), ('article', later))}

    def quick(label, path, js):
        before = without[path, js]
        limit = before * 4 + 250
        took = measure(path, js, limit)
        check(took <= limit, f'{label} ({took:.0f} ms, without the list {before:.0f})')

    use(filters(4000, lambda i: f'##div:has(* * * * [data-n{i}])'))
    quick('4,000 :has() filters: 20 new elements', 'boxes', add)
    quick('4,000 :has() filters: 8 elements removed', 'boxes', remove)
    use(filters(4000, lambda i: f'news.test##div:has(* * * * [data-n{i}])'))
    quick('4,000 :has() filters for this site: 20 new elements', 'boxes', add)

    use(filters(1000, lambda i: f'##[data-n{i}] ~ div'))
    quick('1,000 ~ filters: the page opens', 'boxes', show)
    quick('1,000 ~ filters: 2 elements removed', 'boxes', remove_two)
    use(filters(1000, lambda i: f'news.test##[data-n{i}] ~ div'))
    quick('1,000 ~ filters for this site: the page opens', 'boxes', show)

    # Firefox 140 on macOS 27 runs no add-on's scripts in pages, and a check that
    # passes because of that would say nothing.
    use('news.test##.offer:has-text(offer)\n' + filters(23, lambda i: f'news.test##div:has(div:contains(word{i}))'))
    driver.get('https://news.test/boxes')
    if fox.until(lambda: driver.execute_script("return !document.querySelector('.offer').getClientRects().length"), 10):
        quick('23 text filters: small changes in a long article', 'article', later)
    else:
        print('SKIP 23 text filters: this Firefox does not run them')

    # What must stay: ordinary filters in such a list, and more of them than all
    # the lists in Settings have together.
    gone = '''const shown=s=>document.querySelector(s).getClientRects().length>0;return ['.promo-box','.offer','.sponsor-label'].filter(shown);'''
    # A list keeps its first :has() filters.
    ordinary = '##section:has(> .sponsor-label)\n%s\n##.promo-box\nnews.test##.offer'
    for name, slow in (('beside 4,000 slow ones', filters(4000, lambda i: f'##div:has(* * * * [data-n{i}])')),
                       ('after 60,000 others', filters(60000, lambda i: f'##.n{i}ab') + '\n' + filters(400, lambda i: f'news.test##.m{i}ab')
                        + '\n' + filters(80, lambda i: f'news.test##.k{i}ab:has(> a[href*="/k{i}/"])'))):
        said = use(ordinary % slow)
        driver.get('https://news.test/boxes')
        fox.until(lambda: not driver.execute_script(gone), 10)
        left = driver.execute_script(gone)
        check(not said and not left, f'Ordinary hiding filters work {name} {said or left or ""}'.rstrip())
finish()
