"""A hiding rule with a bracket or quote that never closes must stop only
itself. Every kind of it, wherever a rule can come from, right after a save and
after Firefox was closed and opened again."""
from concurrent.futures import ThreadPoolExecutor
from tempfile import TemporaryDirectory
import json
import re
import zipfile

from kit import Fox, check, finish

# Firefox closes these by itself when it is asked about the selector alone.
OPEN = ['.a[b="c', ".a[b='c", '.a[b="c]', '.x:has(.y', '.x:not(.y', '.a[b]:not([c]', '.x:nth-child(2', '.a:lang(en', '.a:is(.b,',
        '.a[b="c\\]', '.x:has(.y\\)', '.a, .b[c', '.a, .b:has(.c', '.a) or (display:block', '.a) or selector(.b']
# These it refuses, but the worker that prepares the next start can't ask.
LATER = ['.a[b', '.a[b=c', '.a(b', '.a[', '.a[b)', '.a[b="c"', '.a[b="c" i', '.a[b=c"d]', '.a"b', ".a'b", '.a[b="c"]"']
# Wrong or stopped in other ways. The rules around them are safe today.
SAFE = ['.a)', '.a]', '.a:has(.b))', '.x:has(.y]', '.a..b', '.a >', '.a"b"', '.a[b=c d]', '.a:bogus(x)', '.a<!--', '.a/*', '.a/*b*/', '.a/ *', '.a\\', '.a{', '.a;']
# Odd but right: these must go on hiding.
RIGHT = {'.q1\\(b': 'q1(b', '.q2[data-n="c)"]': 'q2', '.q3[data-n="a[b"]': 'q3', ".q4[data-n='\"']": 'q4', '.q5:has(> .in)': 'q5', '.q6, .q7:not(.q8)': 'q6', '.q9:not([data-n*="]"])': 'q9'}
DATA = {'q2': 'c)', 'q3': 'a[b', 'q4': '&quot;'}

PAGE = '<!doctype html><title>News</title><p id="news">News</p>' + ''.join(
    f'<div class="{name}">{name}</div>' for name in ('ad-banner', 'own', 'connatix', 'site', 'other', 'linked', 'linked-site', 'fresh', 'picked')) + \
    '<b class="label">Sponsored</b><i class="styled">styled</i>' + ''.join(f'<u class="{c}" data-n="{DATA.get(c, "")}"><s class="in">x</s></u>' for c in RIGHT.values())
ROWS = '[...document.querySelectorAll("body > *")]'


def shown(fox, address='https://news.test/'):
    """The class or id of everything the page still shows, once hiding is done."""
    fox.driver.get(address)
    fox.until(lambda: not fox.driver.find_element('css selector', '.ad-banner').is_displayed())
    look = lambda: set(fox.driver.execute_script(f'return {ROWS}.filter(e=>e.offsetHeight||e.getClientRects().length).map(e=>e.className||e.id)'))
    now = look()
    while True:
        before, now = now, (fox.driver.execute_async_script('setTimeout(arguments[0],60)'), look())[1]
        if now == before:
            return now


def save(fox, page, message):
    reply = fox.page(page, f'return await browser.runtime.sendMessage({json.dumps(message)})')
    assert 'error' not in reply, reply
    return reply


def prepared(fox):
    """Waits until the lists are ready for the next start."""
    assert fox.until(lambda: fox.background('return !!(await browser.storage.local.get("prepared")).prepared?.text'), 20)


def opened_again(name, text):
    """Installing the copy a second time is an install to Firefox, which reads
    the lists' text again. Opening the browser isn't, and sends no such event."""
    return 'browser.runtime.onInstalled.addListener=()=>{};\n' + text if name == 'background.js' else text


with Fox({'news.test/': PAGE}) as fox:
    page = fox.open('settings.html')

    def left(rules, hidden, selectors):
        lines = [line.replace('BROKEN', s) for line in rules for s in (selectors if 'BROKEN' in line else [''])]
        save(fox, page, {'action': 'rules', 'custom': '\n'.join(lines)})
        return shown(fox) & set(hidden)

    def broken(name, rules, hidden, selectors):
        """Which selectors stop one of the classes in `hidden`, with these
        rules. All in one save first, and one by one when that goes wrong."""
        wrong = []
        if left(rules, hidden, selectors):
            for selector in selectors:
                still = left(rules, hidden, [selector])
                if still:
                    wrong.append(f'{selector} leaves {", ".join(sorted(still))}')
            wrong = wrong or ['only together']
        check(not wrong, f'{name}: {len(selectors) - len(wrong)} of {len(selectors)} broken selectors stop only themselves' + ''.join('\n       ' + w for w in wrong))

    general = ['##BROKEN', '##.own']
    # .own comes later in My filters, .connatix is one of EasyList's own rules.
    broken('general rule, at once', general, ['own', 'connatix'], OPEN)
    broken('general rules Firefox refuses, at once', general, ['own', 'connatix'], LATER + SAFE)
    save(fox, page, {'action': 'rules', 'custom': ''})
    # An element picked by hand on this site comes after the rules for it.
    fox.driver.get('https://news.test/')
    fox.background('''const [tab]=await browser.tabs.query({url:'https://news.test/*'});
      await browser.tabs.executeScript(tab.id,{code:"browser.runtime.sendMessage({action:'hide',selector:'.picked'}).then(()=>1)"});''')
    after = ['news.test##.site', 'news.test#$#.styled { visibility: hidden !important; padding-top: 0 !important; }', 'news.test##.label:has-text(Sponsored)']
    few = ['.a[b="c', '.x:has(.y', '.a, .b[c', '.a) or (display:block']
    for name, line in {'rule for one site': 'news.test##BROKEN', '#?# rule': 'news.test#?#BROKEN', '#$# rule': 'news.test#$#BROKEN { display: none !important; }',
                       ':style() rule': 'news.test##BROKEN:style(display: none !important)'}.items():
        broken(name + ', at once', [line, *after], ['site', 'picked', 'label'], few)
    broken('#$# rule with another effect, at once', ['news.test#$#BROKEN { height: 0 !important; }', *after[2:]], ['label'], few)
    broken('exceptions, at once', ['#@#BROKEN', 'news.test#@#BROKEN', *after, '##.own'], ['site', 'picked', 'label', 'own', 'connatix'], OPEN + LATER)

    # Odd but right selectors, now and as the next start reads them.
    save(fox, page, {'action': 'rules', 'custom': '\n'.join('##' + s for s in RIGHT)})
    still = shown(fox) & set(RIGHT.values())
    check(not still, f'odd but right selectors hide {sorted(still) or ""}')
    # The next start: Fari Guard's own worker prepares the rules, its own
    # reader takes them back, and Firefox counts what is left of the stylesheet.
    lost = fox.background('''const out=[];
      const prepare=input=>new Promise((done,fail)=>{const w=new Worker('prepare.js');w.onmessage=({data})=>{w.terminate();data.error?fail(Error(data.error)):done(data.text);};w.postMessage(input);});
      for(const s of ''' + json.dumps(OPEN + LATER + SAFE + list(RIGHT)) + ''') {
        const index=Filters.load(await prepare({Personal:'##.first\\n##'+s+'\\n##.own\\n##.more\\nnews.test##'+s+'\\nnews.test##.site'}),{});
        const css=Cosmetics.build({extra:index.styles('news.test'),ads:true,hidden:['.picked'],marker:'data-m'}), kept=[];
        let whole=true;
        for(const text of [css.generic,css.specific]) {
          const sheet=new CSSStyleSheet();sheet.replaceSync(text);kept.push(...[...sheet.cssRules].flatMap(r=>r.selectorText.split(', ')));
          whole&&=text.split('\\n').includes(s+'{display:none!important}') && sheet.cssRules.length===text.split('\\n').length;
        }
        out.push([s,['.first','.own','.more','.site','.picked','[data-m]'].filter(x=>!kept.includes(x)),whole]);
      }
      return out;''', 60)
    for name, group in {'selectors Firefox closes by itself': OPEN, 'selectors Firefox refuses': LATER, 'other wrong selectors': SAFE}.items():
        wrong = [f'{s} loses {" ".join(gone)}' for s, gone, _ in lost if s in group and gone]
        check(not wrong, f'read back at the next start, {name}: {len(group) - len(wrong)} of {len(group)} stop only themselves' + ''.join('\n       ' + w for w in wrong))
    check(all(kept and not gone for s, gone, kept in lost if s in RIGHT), 'read back at the next start, odd but right selectors are kept')

# A real second start with the same profile, for every place a rule comes from.
with zipfile.ZipFile(fox.package) as package:
    easylist = package.read('easylist.txt').decode()
newer = re.sub(r'^! Version: \d{12}', '! Version: 209912310000', easylist, count=1, flags=re.M)
LINK = 'https://lists.test/mine.txt'
FRESH = 'https://easylist.to/easylist/easylist.txt'


def twice(case):
    """What the pages still show at once, and after a real second start."""
    selector, source = case
    web = {'news.test/': PAGE, 'other.test/': PAGE,
           'lists.test/mine.txt': f'[Adblock Plus 2.0]\n! Title: Mine\n##{selector}\n##.linked\nnews.test##{selector}\nnews.test##.linked-site\n',
           'easylist.to/easylist/easylist.txt': f'{newer}\n##{selector}\n##.fresh\n'}
    message, hidden = {
        'My filters': ({'action': 'rules', 'custom': f'##{selector}\n##.own\nnews.test##{selector}\nnews.test##.site'}, {'own', 'connatix', 'site'}),
        'a list added by link': ({'action': 'addLink', 'url': LINK}, {'linked', 'linked-site'}),
        'a downloaded EasyList': ({'action': 'fetchList', 'name': 'EasyList'}, {'fresh'})}[source]
    left = []
    with TemporaryDirectory() as profile:
        for again in (False, True):
            with Fox(web, profile=profile, change=opened_again if again else None) as fox:
                if not again:
                    save(fox, fox.open('settings.html'), message)
                    prepared(fox)
                left.append(shown(fox) & hidden)
    return left


cases = [('.a[b', 'My filters'), ('.a(b', 'My filters'), ('.x:has(.y', 'My filters'), ('.a[b="c', 'My filters'), ('.a[b', 'a list added by link'), ('.a(b', 'a downloaded EasyList')]
with ThreadPoolExecutor(6) as pool:
    for (selector, source), left in zip(cases, pool.map(twice, cases)):
        for when, still in zip(('at once', 'after Firefox was closed and opened again'), left):
            check(not still, f'{source}, {selector}: the rules after it hide {when}' + (f' (shown: {", ".join(sorted(still))})' if still else ''))
finish()
