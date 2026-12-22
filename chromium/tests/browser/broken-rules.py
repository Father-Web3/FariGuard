"""A hiding rule with a bracket or quote that never closes must stop only
itself. The set tests/browser/broken-rules.py tries in Firefox, for each place a
rule can come from, at once, after the worker stopped and after Chrome was
closed and opened again."""
from tempfile import TemporaryDirectory
import re

from kit import Chrome, EXT, check, finish

BROKEN = ['.a[b="c', ".a[b='c", '.a[b="c]', '.x:has(.y', '.x:not(.y', '.a[b]:not([c]', '.x:nth-child(2', '.a:lang(en', '.a:is(.b,',
          '.a[b="c\\]', '.x:has(.y\\)', '.a, .b[c', '.a, .b:has(.c', '.a) or (display:block', '.a) or selector(.b',
          '.a[b', '.a[b=c', '.a(b', '.a[', '.a[b)', '.a[b="c"', '.a[b="c" i', '.a[b=c"d]', '.a"b', ".a'b", '.a[b="c"]"',
          '.a)', '.a]', '.a:has(.b))', '.x:has(.y]', '.a..b', '.a >', '.a"b"', '.a[b=c d]', '.a:bogus(x)', '.a<!--', '.a/*', '.a/*b*/', '.a/ *', '.a\\', '.a{', '.a;']
CLASSES = ('own', 'connatix', 'site', 'styled', 'label', 'picked', 'linked', 'linked-site', 'fresh')
PAGE = '<!doctype html><title>News</title><div class="ad-banner">ad</div><p id="news">News</p>' + ''.join(f'<div class="{c}">Sponsored</div>' for c in CLASSES)
FORMS = ['##S', 'news.test##S', 'news.test#?#S', 'news.test#$#S { display: none !important; }', 'news.test#$#S { height: 0 !important; }',
         'news.test##S:style(display: none !important)', '#@#S', 'news.test#@#S']


def every(selectors, *after):
    return '\n'.join([form.replace('S', s, 1) if form[0] != 'n' else 'news.test' + form[9:].replace('S', s, 1) for form in FORMS for s in selectors] + list(after))


def shown(chrome, hidden=CLASSES):
    """Which of these classes the page still shows, once it had time to hide them."""
    page = chrome.tab('https://news.test/')
    chrome.until(lambda: not page.locator('.ad-banner').is_visible())
    look = lambda: [c for c in hidden if page.locator('.' + c).is_visible()]
    chrome.until(lambda: not look(), 3)
    still = look()
    page.close()
    return still


easylist = re.sub(r'^! Version: \d{12}', '! Version: 209912310000', (EXT / 'easylist.txt').read_text(), count=1, flags=re.M)
web = {'news.test/': PAGE,
       'lists.test/mine.txt': '[Adblock Plus 2.0]\n! Title: Mine\n' + every(BROKEN, '##.linked', 'news.test##.linked-site', ''),
       'easylist.to/easylist/easylist.txt': easylist + '\n' + every(BROKEN, '##.fresh', '')}
own = ['##.own', 'news.test##.site', 'news.test#$#.styled { visibility: hidden !important; }', 'news.test##.label:has-text(Sponsored)']
with TemporaryDirectory() as profile, Chrome(web, profile=profile) as chrome:
    def left(selectors):
        reply = chrome.send({'action': 'rules', 'custom': every(selectors, *own)})
        assert 'error' not in reply, reply
        return shown(chrome, ('own', 'connatix', 'site', 'styled', 'label'))

    # All in one save first, and one by one when that goes wrong.
    wrong = []
    if left(BROKEN):
        found = {selector: left([selector]) for selector in BROKEN}
        wrong = [f'{s} leaves {", ".join(still)}' for s, still in found.items() if still] or ['only together']
    check(not wrong, f'My filters: {len(BROKEN) - len(wrong)} of {len(BROKEN)} broken selectors stop only themselves' + ''.join('\n       ' + w for w in wrong))
    for message in ({'action': 'addLink', 'url': 'https://lists.test/mine.txt'}, {'action': 'fetchList', 'name': 'EasyList'}):
        reply = chrome.send(message)
        assert 'error' not in reply, reply
    chrome.ask('const {config={}}=await chrome.storage.local.get("config");await chrome.storage.local.set({config:{...config,hidden:{"news.test":[".picked"]}}});')
    unpicked = [c for c in CLASSES if c != 'picked']
    check(not shown(chrome, unpicked), 'the same in a list added by link and a downloaded EasyList, all at once')
    chrome.sleep_worker()
    check(not shown(chrome, unpicked), 'after the worker stopped')
    chrome.stop()
    chrome.start()
    left = shown(chrome)
    check(not left, f'after Chrome was closed and opened again, an element picked by hand included {left or ""}')
finish()
