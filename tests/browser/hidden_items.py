"""Items hidden by hand come back one by one from Settings, Saved sites. The
others stay hidden, also when two Settings tabs are open."""
from kit import Fox, check, finish

PAGE = '<title>News</title><main id="main"><p>one</p><p>two</p><p>three</p><p>four</p></main>'
HIDDEN = [f'#main > p:nth-of-type({n})' for n in (1, 2, 3)]
STORAGE = {'config': {'autoDefault': True, 'auto': False, 'hidden': {'news.test': HIDDEN, 'other.test': ['body > div:nth-of-type(2)']}, 'sites': {'news.test': {'mode': 'strict', 'rules': {}}}}}
SHOWN = "return [...document.querySelectorAll('main p')].filter(p=>getComputedStyle(p).display!=='none').map(p=>p.textContent)"
# The items listed for a site, opened as a person does.
LIST = '''const wait=ms=>new Promise(done=>setTimeout(done,ms)), row=[...document.querySelectorAll('#sites .row')].find(r=>r.querySelector('b').textContent.startsWith(SITE));
const box=row?.querySelector('details');if(!box) return null;
if(!box.open) box.querySelector('summary').click();
await wait(150);
return {title:box.querySelector('summary').textContent,items:[...box.querySelectorAll('code')].map(c=>c.textContent)};'''
PRESS = '''const row=[...document.querySelectorAll('#sites .row')].find(r=>r.querySelector('b').textContent.startsWith(SITE)), status=document.getElementById('status');
status.textContent='';[...row.querySelectorAll('details button')][INDEX].click();
for(let i=0;i<60 && !status.textContent;i++) await new Promise(done=>setTimeout(done,50));
await new Promise(done=>setTimeout(done,150));return status.textContent;'''


def saved(fox):
    return fox.background("return (await browser.storage.local.get('config')).config.hidden")


with Fox({'news.test/': PAGE}, storage=STORAGE) as fox:
    fox.driver.get('http://news.test/')
    check(fox.until(lambda: fox.driver.execute_script(SHOWN) == ['four']), 'set up: three items are hidden')
    first, second = fox.open('settings.html#sites', active=False), fox.open('settings.html#sites', active=False)
    for page in (first, second):
        fox.until(lambda: fox.page(page, "return !document.getElementById('save').disabled"))
    run = lambda page, js, site='news.test', index=0: fox.page(page, js.replace('SITE', repr(site)).replace('INDEX', str(index)))
    found = run(first, LIST)
    check(bool(found) and found['title'] == '3 hidden items' and found['items'] == ['#main › p 3', '#main › p 2', '#main › p 1'],
          f'Saved sites lists the hidden items of a site, the newest first: {found}')
    if not found:
        finish()
    check(run(first, LIST, 'other.test') == {'title': '1 hidden item', 'items': ['div 2']}, 'and those of another site apart')
    said = run(first, PRESS, index=1)
    check('Reload the page' in said and saved(fox)['news.test'] == [HIDDEN[0], HIDDEN[2]], f'Show again brings back the one that was chosen: "{said}"')
    fox.driver.refresh()
    check(fox.until(lambda: fox.driver.execute_script(SHOWN) == ['two', 'four']), 'the page shows it after a reload, and the others stay hidden')
    check(run(first, LIST)['items'] == ['#main › p 3', '#main › p 1'], 'the list stays open, without that item')
    found = fox.until(lambda: (lambda r: r if len(r['items']) == 2 else None)(run(second, LIST)))
    check(bool(found) and found['items'] == ['#main › p 3', '#main › p 1'], 'the other Settings tab shows the same')
    # A tab that is behind asks for one that is back already.
    reply = fox.page(second, f"return await browser.runtime.sendMessage({{action:'show',site:'news.test',selector:{HIDDEN[1]!r}}})")
    check('error' not in reply and saved(fox)['news.test'] == [HIDDEN[0], HIDDEN[2]], 'bringing back the same item twice changes nothing else')
    run(second, PRESS, index=0)
    run(first, PRESS, index=0)
    check('news.test' not in saved(fox) and saved(fox)['other.test'] == ['body > div:nth-of-type(2)'], 'each tab brings one back, and the last one takes the site’s entry with it')
    fox.driver.refresh()
    check(fox.until(lambda: len(fox.driver.execute_script(SHOWN)) == 4), 'the page is whole again')
    check(run(first, LIST) is None and fox.page(first, "return document.getElementById('sites').textContent").count('Strict profile') == 1, 'the site’s profile stays')
finish()
