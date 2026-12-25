"""Going back to the copy a list had before its last update, the same in both
builds. The tests of each build give it a browser: run(js) in an open Settings
page, asked() what a page loaded, daily() for the daily check, web what each
address serves, stored() what storage.local holds, limit(bytes) for a storage
that is full at that size, and again() to start the extension again."""
from datetime import timedelta
import json

from copies import FILTERS, LISTS, NAMES, NOW, copy, host, packaged, page

LINK = 'https://lists.test/mine.txt'
PAGE = page(['a', 'b', 'c', 'd']) + ''.join(f'<img src="http://{x}-link.test/x.png">' for x in 'ab')
WAIT = '''const said=document.getElementById('status'), wait=ms=>new Promise(done=>setTimeout(done,ms));said.textContent='';
const button=%s;if(!button || button.hidden) return null;const label=button.textContent;button.click();
for(let i=0;i<400 && (!said.textContent || said.textContent.endsWith('…'));i++) await wait(50);
await wait(100);return [said.textContent,label];'''
BACK = {'HaGeZi': "document.getElementById('backHaGeZi')", 'malware': "document.getElementById('backMalware')"}
rows = lambda name: f"document.querySelector('[data-list={name}]')"
back_button = lambda name: BACK.get(name) or rows(name) + "?.querySelector('button.back')"
update_button = lambda name: "document.getElementById('update')" if name in BACK else f"[...{rows(name)}.querySelectorAll('button')].find(b=>b.textContent==='Update')"


def judge(check, package, run, asked, daily, web, stored, limit, again):
    # From now on, because the packaged lists can be a few minutes old.
    texts = {(n, x): copy(package, n, x, NOW + timedelta(minutes=m)) for n in NAMES for x, m in (('a', 1), ('b', 10), ('c', 20), ('d', 30))}

    def publish(x, names=NAMES):
        for n in names:
            web[LISTS[n][1]] = texts[n, x]

    def used(x, names=NAMES):
        seen = asked()
        return [n for n in names if f'http://{host(n, x)}/x.png' not in seen]
    press = lambda button: run(WAIT % button)
    wrong = lambda found, names=NAMES: f" (not {', '.join(n for n in names if n not in found)})" if found != names else ''
    offered = lambda: [n for n in NAMES if run(f"const b={back_button(n)};return !!b && !b.hidden && b.textContent")]
    keys = lambda: sorted(k for k in stored() if k.startswith('earlier:'))

    check(not offered() and not keys(), 'without an update there is nothing to go back to')
    # Back to the packaged copy, and forward again.
    publish('a')
    for n in FILTERS:
        press(update_button(n))
    press(update_button('HaGeZi'))
    check(used('a') == NAMES and offered() == NAMES, 'set up: every list was updated once, and each has a button to go back' + wrong(offered()))
    said = press(back_button('Georgian'))
    check(bool(said) and not used('a', ['Georgian']) and 'Built-in copy' in run(f"return {rows('Georgian')}.textContent") and 'Georgian' not in stored()['filters']['lists'],
          f'back to the copy that is built in: {said}')
    said = press(back_button('Georgian'))
    check(bool(said) and 'newer copy' in said[1] and used('a', ['Georgian']) == ['Georgian'], f'and forward again: {said}')
    # An update every list regrets.
    publish('b')
    daily()
    check(used('b') == NAMES, 'set up: the daily check brought the next copies' + wrong(used('b')))
    kept = stored()
    check(all(kept.get('earlier:' + n) == texts[n, 'a'] for n in NAMES), 'the copy before each is kept, and only that one')
    for n in NAMES:
        said = press(back_button(n))
        check(bool(said) and 'other copy is in use' in said[0] and used('a', [n]) == [n], f'{n} goes back: {said}')
    daily()
    check(used('a') == NAMES, 'the daily check leaves them there while the publisher still has the copy that was left' + wrong(used('a')))
    for n in ('EasyList', 'HaGeZi'):
        said = press(update_button(n))
        check('still has the copy you went back from' in said[0] and used('a', [n]) == [n], f'Update doesn’t bring it back either: "{said[0]}"')
    again()
    check(used('a') == NAMES, 'they stay after a new start' + wrong(used('a')))
    said = press(back_button('EasyPrivacy'))
    check(bool(said) and 'newer copy' in said[1] and used('b', ['EasyPrivacy']) == ['EasyPrivacy'], f'the newer copy can be used again: {said}')
    publish('c')
    daily()
    check(used('c') == NAMES, 'the next copy of the publisher is taken' + wrong(used('c')))
    kept = stored()
    check(kept['earlier:EasyList'] == texts['EasyList', 'a'] and kept['earlier:EasyPrivacy'] == texts['EasyPrivacy', 'b'], 'and the one that was in use can come back')
    # A list added by link.
    rules = ''.join(f'||x{i}.test^\n' for i in range(5))
    web['lists.test/mine.txt'] = '! Title: Mine\n||a-link.test^\n' + rules
    run(f"await browser.runtime.sendMessage({{action:'addLink',url:'{LINK}'}});await new Promise(done=>setTimeout(done,500))")
    web['lists.test/mine.txt'] = '! Title: Mine\n||b-link.test^\n' + rules
    press(update_button('Link1'))
    said = press(back_button('Link1'))
    seen = asked()
    check(bool(said) and 'http://a-link.test/x.png' not in seen and 'http://b-link.test/x.png' in seen, f'a list added by link goes back too: {said}')
    run("await browser.runtime.sendMessage({action:'removeLink',name:'Link1'});await browser.runtime.sendMessage({action:'drop',name:'EasyList'});await browser.runtime.sendMessage({action:'rollback'})")
    check(keys() == ['earlier:EasyPrivacy', 'earlier:Georgian', 'earlier:malware'] and sorted(stored()['checks']['earlier']) == ['EasyPrivacy', 'Georgian', 'malware'], f'a list that is removed, turned off or reset takes its earlier copy along: {keys()}')
    # Storage with room for the lists, but not for earlier copies.
    run("await browser.runtime.sendMessage({action:'enable',name:'EasyList'})")
    publish('d')
    # Firefox empties its prepared lists with each change, Chrome keeps them.
    now = stored()
    limit(sum(len(json.dumps(v)) for k, v in now.items() if k != 'prepared' or 'wake' in now) + int(1.3 * len(texts['EasyList', 'd'])))
    said = press(update_button('EasyList'))
    check('up to date' in said[0] and used('d', ['EasyList']) == ['EasyList'] and 'earlier:EasyList' not in stored() and not run(f"return {back_button('EasyList')}"),
          f'without room for the earlier copy the update still works: "{said[0]}"')
    before = {k: v for k, v in stored().items() if k not in ('wake', 'prepared', 'checks')}
    limit(1000)
    said = press(update_button('Georgian'))
    limit(0)
    after = {k: v for k, v in stored().items() if k not in ('wake', 'prepared', 'checks', 'earlier:Georgian')}
    check('couldn’t save' in said[0] and {**before, 'earlier:Georgian': 0} == {**after, 'earlier:Georgian': 0} and used('c', ['Georgian']) == ['Georgian'], f'without any room nothing changes: "{said[0]}"')
