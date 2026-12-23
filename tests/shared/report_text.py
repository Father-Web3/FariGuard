"""Report a problem, the same in both builds. The tests of each build give it
run(js) in the popup for the page at PAGE, settings(js) in Settings, stored()
what storage.local holds, and hits, every address that was asked for. GitHub is
the test's own server here."""
import json
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

SITE, PAGE = 'www.myvideo.ge', 'https://www.myvideo.ge/films/one?token=abc#part'
WEB = {'www.myvideo.ge/films/one': '<title>Film</title>' + ''.join(f'<script src="https://{h}/a.js"></script>' for h in ('ad.doubleclick.net', 'myvideo.adnxs.com', 'mine.example.net')),
       'github.com/Father-Web3/FariGuard/issues/new': '<title>New issue</title>'}
STORAGE = {'config': {'autoDefault': True, 'auto': False, 'block': ['example.net']}, 'filters': {'custom': '||myvideo-secret.example^', 'off': {}, 'lists': {'Link1': '||a.test^\n'}, 'dates': {}, 'links': {'Link1': {'url': 'https://lists.test/private.txt', 'title': 'Private list'}}}}
READ = "const box=document.getElementById('reportBox');for(let i=0;i<100 && !box.querySelector('pre')?.textContent;i++) await new Promise(done=>setTimeout(done,30));return box.querySelector('pre')?.textContent||'';"
TICK = "document.querySelector('#reportBox input').click();return document.querySelector('#reportBox pre').textContent;"
OPEN = "document.querySelector('#reportBox button').click();"


def judge(check, name, run, settings, stored, hits, until):
    asked = lambda: [h for h in hits if 'github.com' in h and 'favicon' not in h]
    before = stored()
    text = run("document.getElementById('repair').click();document.getElementById('report')?.click();" + READ if run("return !!document.getElementById('report')") else "return ''")
    print('     ' + text.replace('\n', '\n     '))
    check(all(x in text for x in (name, 'Lists: EasyList', '1 added by link', 'Profile: balanced', '- ad.doubleclick.net · script')), 'Fix this site shows the whole report: version, browser, lists, profile and what was blocked')
    if not text:
        return
    check('myvideo' not in text and 'films' not in text and "[has this site’s name in it]" in text, 'the site isn’t named, also not where a blocked host has its name')
    check('Private' not in text and 'secret' not in text and 'lists.test' not in text, 'nor are the person’s own filters and lists')
    named = run(TICK)
    check('Page: https://www.myvideo.ge/films/one\n' in named and 'myvideo.adnxs.com' in named and 'token' not in named, 'ticking the box adds the address, without what comes after the ?')
    check(run(TICK) == text, 'and takes it out again')
    check(not asked() and stored() == before, 'nothing has been sent or saved so far')
    run("setTimeout(()=>{%s},50)" % OPEN)
    until(asked)
    sent = asked()
    if len(sent) != 1:
        print('     sent:', sent)
    query = parse_qs(urlsplit(sent[0]).query) if sent else {}
    check(len(sent) == 1 and query['title'][0] + '\n\n' + query['body'][0] == text, 'Open on GitHub opens exactly the text that was shown')
    check(not any('myvideo' in h for h in sent), 'and its address doesn’t name the site either')
    hits.clear()
    text = settings("document.getElementById('problem').click();" + READ)
    check(name in text and 'Blocked' not in text and 'Profile' not in text and not asked(), 'Settings has a report without a page')
    settings("setTimeout(()=>{%s},50)" % OPEN)
    check(bool(until(asked)), 'and opens it the same way')
    # Another language, while the report is open. Not from English: what the page
    # shows at its first change is translated with the page itself.
    ka = json.loads((Path(__file__).resolve().parents[2] / 'extension/language-ka.json').read_text())
    choose = ("const menu=document.getElementById('language');menu.value='%s';menu.dispatchEvent(new Event('change'));"
              "for(let i=0;i<100 && document.documentElement.lang!=='%s';i++) await new Promise(done=>setTimeout(done,30));await new Promise(done=>setTimeout(done,100));")
    settings(choose % ('de', 'de'))
    settings("document.getElementById('problem').click();await new Promise(done=>setTimeout(done,500));" + READ)
    said = settings(choose % ('ka', 'ka') + "const box=document.getElementById('reportBox');return [box.querySelector('p').textContent,box.querySelector('button').textContent,box.querySelector('pre').textContent];")
    check(said == [ka['This text opens as a new report on GitHub. GitHub gets it when the page opens, and it is public once you submit it there.'], ka['Open on GitHub'], text],
          f'an open report follows the language of Settings, and its text stays ({said[1]})')
