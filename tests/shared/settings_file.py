"""What a settings file must do in a real browser, the same in both builds. The
tests of each build give it a browser: run(js) in an open Settings page,
stored() what storage.local holds, web what each address serves, hits what was
asked for, break_storage(on), and again() to start the extension again."""
import json

LINK, DEAD = 'https://lists.test/mine.txt', 'https://gone.test/list.txt'
GERMAN = 'raw.githubusercontent.com/AdguardTeam/FiltersRegistry/master/platforms/extension/ublock/filters/6.txt'
WEB = {'lists.test/mine.txt': '[Adblock Plus 2.0]\n! Title: Another title\n' + ''.join(f'||mine-{n}.test^\n' for n in range(30)),
       GERMAN: '[Adblock Plus 2.0]\n! Title: AdGuard German filter\n' + ''.join(f'||german-ad-server-number-{n}.test^\n' for n in range(900))}
# A file with something of everything. Whatever is made with it must give it back.
FILE = {
    'format': 2, 'language': 'ka', 'auto': True, 'clean': True, 'cosmetic': True, 'popups': True, 'fonts': False, 'badge': False, 'documents': False, 'malware': True,
    'block': 'ads.example.org\nbad.example.org', 'allow': 'video.example.org',
    'sites': {'news.example.org': {'mode': 'custom', 'types': ['script', 'font'], 'clean': True, 'rules': {'cdn.example.net|script': 'allow', 'x.example.net|image': 'block'}},
              'quiet.example.org': {'mode': 'off', 'types': [], 'clean': False, 'rules': {}}},
    'families': {'example.com': {'mode': 'strict', 'types': [], 'clean': False}},
    'hidden': {'news.example.org': ['#side', 'body > div:nth-of-type(2) > p:nth-of-type(1)'], 'other.example.org': ['#top']},
    'filters': '||mine.example.org^\n@@||fine.example.org^$document\n||ads.example.net^$third-party,badfilter\n! ქართული\nexample.org##.box',
    'lists': ['EasyList', 'Georgian', 'German'], 'links': [{'url': LINK, 'title': 'Mine'}]}
PARTS = ['sites', 'families', 'hidden', 'filters', 'lists', 'links', 'language', 'block', 'allow', 'clean', 'badge', 'format']

# Opens a file as Load settings file does. Returns the lines of the review, or
# what the page says instead.
OPEN = '''const banner=document.getElementById('banner'), status=document.getElementById('status'), wait=ms=>new Promise(done=>setTimeout(done,ms));
status.textContent='';banner.hidden=true;const files=new DataTransfer();files.items.add(new File([TEXT],'settings.json',{type:'application/json'}));
document.getElementById('file').files=files.files;document.getElementById('file').dispatchEvent(new Event('change'));
for(let i=0;i<150 && banner.hidden && !status.textContent;i++) await wait(50);
return {note:status.textContent,lines:[...document.querySelectorAll('#bannerList li')].map(li=>(li.querySelector('summary')||li).textContent),
  red:[...document.querySelectorAll('#bannerList .first')].length,more:[...document.querySelectorAll('#bannerList pre')].map(p=>p.textContent).join('\\n')};'''
# Presses a button of the banner and waits until the page says how it went.
PRESS = '''const status=document.getElementById('status'), wait=ms=>new Promise(done=>setTimeout(done,ms));
status.textContent='';document.querySelectorAll('#bannerActions button')[INDEX].click();
for(let i=0;i<400 && (!status.textContent || /…$/.test(document.getElementById('bannerText').textContent)) && INDEX===0;i++) await wait(50);
await wait(400);
return {note:status.textContent,banner:document.getElementById('banner').hidden?'':document.getElementById('bannerText').textContent,lang:document.documentElement.lang};'''
EXPORT = '''let made;const make=URL.createObjectURL;URL.createObjectURL=b=>{made=b;return make.call(URL,b);};
const click=HTMLAnchorElement.prototype.click;HTMLAnchorElement.prototype.click=()=>{};
document.getElementById('export').click();
for(let i=0;i<100 && !made;i++) await new Promise(done=>setTimeout(done,50));
HTMLAnchorElement.prototype.click=click;URL.createObjectURL=make;
return made?await made.text():'';'''


def judge(check, run, stored, web, hits, break_storage, again):
    opened = lambda data: run(OPEN.replace('TEXT', json.dumps(data if isinstance(data, str) else json.dumps(data))))
    press = lambda index=0: run(PRESS.replace('INDEX', str(index)))
    exported = lambda: json.loads(run(EXPORT) or '{}')
    settings = lambda: {k: v for k, v in stored().items() if k in ('config', 'filters', 'language')}
    web.update(WEB)

    # ---------- What is in the file, before anything is saved ----------
    before, asked = settings(), len(hits)
    found = opened(FILE)
    print('    ', *found['lines'], sep='\n       ')
    wanted = ['Turns off: EasyPrivacy', 'Protection off (1): quiet.example.org', 'Adds a list by link: ' + LINK, 'New exceptions in My filters: 2', 'Turns on: Clean tracking parameters from links',
              'Turns off: Show blocked count on the toolbar', 'Block: 2 added, 0 removed', 'Allow: 1 added, 0 removed', 'Saved sites: 3 added, 0 removed',
              'Saved exceptions: 2 added, 0 removed', 'Hidden items: 3 added, 0 removed', 'My filters: 5 added, 0 removed', 'Filter lists: 1 added, 1 removed',
              'Added by link: 1 added, 0 removed', 'Language: ქართული']
    missing = [w for w in wanted if w not in found['lines']]
    check(not missing, 'the review shows every part of the file' + (f' (not {missing})' if missing else ''))
    check(found['red'] == 4 and found['lines'][:4] == wanted[:4], 'what takes away protection, and new addresses, come first')
    check(all(x in found['more'] for x in ('+ ads.example.org', 'example.com', 'news.example.org · Custom profile · Scripts · Fonts', 'cdn.example.net · Scripts', '#side', '+ @@||fine.example.org^$document', '+ German', '− EasyPrivacy')), 'every single change can be opened')
    now, more = settings(), [str(hit) for hit in hits[asked:]]
    changed = [k for k in {**before, **now} if before.get(k) != now.get(k)]
    check(not changed and not more, 'nothing is saved or downloaded before Save settings' + (f' (saved {changed}, asked {more[:5]})' if changed or more else ''))
    press(1)
    check(settings() == before and run("return document.getElementById('block').value") == '', 'Discard leaves everything as it was')

    lines = opened({'block': '', 'allow': '', 'lists': []})['lines']
    check(lines[:3] == ['Turns off: EasyList', 'Turns off: EasyPrivacy', 'Turns off: Georgian · Fari List'] and lines[3].startswith('Opens without a warning ('), f'a file without lists: which ones it turns off, and the sites that lose their warning, come first ({lines[:4]})')
    press(1)

    # ---------- All or nothing ----------
    opened(FILE)
    break_storage(True)
    said = press()
    break_storage(False)
    check(settings() == before and 'couldn’t save' in said['note'] and 'not saved' in said['banner'], f'when saving fails nothing changes, and the review stays: "{said["note"]}"')
    check(run("return (await browser.runtime.sendMessage({action:'info'})).config.block.length") == 0, 'the settings in use stay the same too')

    # ---------- Round trip ----------
    said = press()
    now = settings()
    check(now.get('language') == 'ka' and said['lang'] == 'ka' and now['config']['block'] == FILE['block'].split('\n') and now['config']['hidden'] == FILE['hidden'] and
          now['config']['sites'] == FILE['sites'], f'Save settings saves all of it: "{said["note"]}"')
    check('||german-ad-server-number-5.test^' in now['filters']['lists'].get('German', '') and 'mine-5' in now['filters']['lists'].get('Link1', '') and now['filters']['off'] == {'EasyPrivacy': True},
          'the lists it turns on are downloaded, and the others are off')
    back = exported()
    wrong = [k for k in PARTS if back.get(k) != FILE[k]]
    check(not wrong, 'the export gives back the same file' + (f' (not {wrong})' if wrong else ''))
    check(not any('ad-server-number' in str(v) or 'EasyList' in str(v) and k != 'lists' for k, v in back.items()), 'without the text of any list')
    again()
    now = run("const {config}=await browser.runtime.sendMessage({action:'info'}), r=await browser.runtime.sendMessage({action:'filters'});return [config.sites,config.hidden,r.custom,r.enabled]")
    check(now == [FILE['sites'], FILE['hidden'], FILE['filters'], ['EasyList', 'Georgian', 'German', 'Link1']], 'after a new start everything is still there')


def judge_bad(check, run, stored, web, hits):
    """Files that are damaged, hostile or very large."""
    opened = lambda data: run(OPEN.replace('TEXT', json.dumps(data if isinstance(data, str) else json.dumps(data))))
    press = lambda index=0: run(PRESS.replace('INDEX', str(index)))
    web.update(WEB)
    base = {'block': '', 'allow': ''}
    before = stored().get('config')
    for name, data in {'text that isn’t JSON': '{"block":', 'a number': '5', 'null': 'null', 'a list': '[]', 'no domain lists': {'clean': True}, 'a switch that is text': {**base, 'clean': 'yes'},
                       'sites as a list': {**base, 'sites': []}, 'hidden items as text': {**base, 'hidden': 'x'}, 'links as a number': {**base, 'links': 4}, 'filters as an object': {**base, 'filters': {}}}.items():
        found = opened(data)
        check('Invalid settings file' in found['note'] and not found['lines'], f'{name}: "{found["note"]}"')
    for data, text in (({**base, 'format': 9}, 'newer Fari Guard'), ({**base, 'filters': 'x' * 200001}, '200,000'), ({**base, 'filters': '!#if env_firefox\n||a.test^'}, '!#endif'),
                       ({**base, 'block': 'not a domain'}, 'Line 1: “not a domain” isn’t a domain'), ({**base, 'filters': 'x' * 5000001}, 'too large'),
                       ({**base, 'sites': {f's{n}.test': {'mode': 'off'} for n in range(5001)}}, 'too large')):
        found = opened(data)
        check(text in found['note'] and not found['lines'], f'refused with its reason: "{found["note"]}"')
    mark = '<img src=x onerror=window.hacked=1>'
    evil = {**base, 'filters': f'example.org##.a\n{mark}', 'language': mark, mark: 1, 'lists': [mark, 'EasyList', 'EasyPrivacy', 'Georgian'],
            'sites': {mark: {'mode': 'off'}, 'com': {'mode': 'off'}, 'a.example.org': {'mode': mark}, 'b.example.org': {'rules': {mark + '|script': 'allow'}}},
            'families': {'co.uk': {'mode': 'off'}}, 'hidden': {'a.example.org': ['*{} body', mark, '#fine']},
            'links': [{'url': 'http://a.example.org/' + mark, 'title': 'x'}, {'url': LINK, 'title': mark}, {'url': 'javascript:alert(1)'}]}
    found = opened('{"__proto__":{"polluted":1},' + json.dumps(evil)[1:])
    print('    ', *found['lines'], sep='\n       ')
    check(found['lines'][-1].startswith('Left out, because Fari Guard can’t use it: ') and not any('co.uk' in x or 'Protection off' in x for x in found['lines']), 'what can’t be used is left out and counted')
    said = press()
    now = stored()
    check(now['config']['hidden'] == {'a.example.org': ['#fine']} and now['config']['sites'] == {} and now['config']['families'] == {} and list(now['filters']['links'].values()) == [{'url': LINK, 'title': mark}],
          f'and never saved: "{said["note"]}"')
    check(run("location.hash='#lists';await new Promise(done=>setTimeout(done,300));return !window.hacked && !document.querySelector('img[src=x]') && ({}).polluted===undefined && document.getElementById('sources').textContent.includes('<img src=x')"),
          'text from a file is only ever shown as text')
    # A list whose site is gone doesn't hold back the rest.
    found = opened({**base, 'filters': '||kept.example.org^', 'links': [{'url': DEAD, 'title': 'Gone'}]})
    said = press()
    now = stored()
    check('Gone' in said['banner'] and now['filters']['custom'] == '||kept.example.org^' and [l['url'] for l in now['filters']['links'].values()] == [DEAD], f'a list that can’t be downloaded is named, and its link is kept: "{said["note"]}" "{said["banner"]}"')
    row = "[...document.querySelectorAll('#sources .list')].find(l=>l.textContent.includes('Gone'))"
    check('Not downloaded yet' in run(f'return {row}.textContent'), 'its row says so')
    web['gone.test/list.txt'] = WEB['lists.test/mine.txt']
    run(f"[...{row}.querySelectorAll('button')].find(b=>b.textContent==='Update').click();for(let i=0;i<100 && !{row}?.textContent.includes('30 rules');i++) await new Promise(done=>setTimeout(done,50));")
    check('30 rules' in run(f'return {row}.textContent'), 'and Update brings it when its site is back')
    # A file from before 0.7.0 has only the switches and the domain lists.
    found = opened({'clean': True, 'block': 'old.example.org', 'allow': ''})
    press()
    after = stored()
    check(after['config']['block'] == ['old.example.org'] and after['config']['hidden'] == now['config']['hidden'] and after['filters'] == {**now['filters'], **{k: after['filters'][k] for k in ('lists', 'dates')}},
          'a file from before 0.7.0 changes the switches and domain lists, and nothing else')
    # 3,000 sites, most of a large file.
    many = {**base, 'sites': {f's{n}.example{n}.org': {'mode': 'strict', 'types': [], 'clean': False, 'rules': {f'cdn{n}.example.net|script': 'allow'}} for n in range(3000)}}
    found = opened(many)
    said = press()
    check(f'Saved sites: 3,000 added, 0 removed' in found['lines'] and len(stored()['config']['sites']) == 3000, f'3,000 sites are saved: "{said["note"]}"')
    # Windows line ends, in a settings file, a text file and a paste.
    opened({**base, 'filters': '||one.example.org^\r\n||two.example.org^\r\n'})
    press()
    APPLY = '''const box=document.getElementById('customRules'), wait=ms=>new Promise(done=>setTimeout(done,ms));
const status=document.getElementById('status'), banner=document.getElementById('banner');status.textContent='';WRITE;await wait(200);status.textContent='';
document.getElementById('saveRules').click();for(let i=0;i<100 && !status.textContent && banner.hidden;i++) await wait(50);
return [banner.hidden,(await browser.runtime.sendMessage({action:'filters'})).custom];'''
    paste = "box.focus();box.select();document.execCommand('insertText',false,'||five.example.org^\\r\\n||six.example.org^')"
    load = "const f=new DataTransfer();f.items.add(new File(['||three.example.org^\\r\\n||four.example.org^'],'mine.txt'));const pick=document.getElementById('rulesFile');pick.files=f.files;pick.dispatchEvent(new Event('change'))"
    for name, write, wanted in (('a settings file', "box.value+='||more.example.org^'", '||one.example.org^\n||two.example.org^\n||more.example.org^'),
                                ('a text file', load, '||three.example.org^\n||four.example.org^'), ('a paste', paste, '||five.example.org^\n||six.example.org^')):
        for text, again in ((write, wanted), ("box.value+='\\n! end'", wanted + '\n! end')):
            found = run("location.hash='#filters';" + APPLY.replace('WRITE', text))
            check(found == [True, again], f'My filters from {name} with Windows line ends can be changed and applied' + ('' if found == [True, again] else f': {found}'))
