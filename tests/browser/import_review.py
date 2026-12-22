"""The review of a settings file names every setting the file changes, wherever
it is in Settings, before anything is saved."""
import json

from kit import Fox, check, finish

SWITCHES = ['auto', 'clean', 'cosmetic', 'popups', 'fonts', 'badge', 'cname', 'redirects', 'documents', 'malware']
# Opens a settings file in Settings, as chosen with Import, and returns what the
# review message says, with the name of the switch each field belongs to.
OPEN = '''const banner=document.getElementById('banner');
const files=new DataTransfer();files.items.add(new File([JSON.stringify(DATA)],'settings.json',{type:'application/json'}));
document.getElementById('file').files=files.files;document.getElementById('file').dispatchEvent(new Event('change'));
for(let i=0;i<50 && banner.hidden;i++) await new Promise(done=>setTimeout(done,100));
const said=banner.hidden?'':document.getElementById('bannerText').textContent;
const names=Object.fromEntries([...document.querySelectorAll('.setting input')].map(c=>[c.id,c.closest('.setting').querySelector('b').textContent]));
const after=Object.fromEntries(Object.keys(names).map(k=>[k,document.getElementById(k).checked]));
if(!banner.hidden) document.querySelectorAll('#bannerActions button')[1].click();
for(let i=0;i<50 && !banner.hidden;i++) await new Promise(done=>setTimeout(done,100));
return {said,names,after};'''


def review(run, config, never):
    """run(js) runs in an open Settings page. config: the settings now.
    never: switches a file doesn't change."""
    now = {k: v for k, v in config.items() if isinstance(v, bool)}
    lists = {'block': '\n'.join(config['block']), 'allow': '\n'.join(config['allow'])}
    ask = lambda **changes: run(OPEN.replace('DATA', json.dumps({**{k: now[k] for k in SWITCHES if k in now}, **lists, **changes})))
    same = ask()
    print('     a file with nothing new says:', same['said'])
    for key in SWITCHES:
        if key not in now:
            continue
        found = ask(**{key: not now[key]})
        name = found['names'][key]
        if key in never:
            check(found['after'][key] == now[key], f'a file doesn’t change “{name}”')
        else:
            check(found['after'][key] != now[key] and name in found['said'], f'the review names “{name}” when a file turns it {"off" if now[key] else "on"}')
            check(name not in same['said'], 'and not when the file leaves it as it is')
    for key, name in (('block', 'Block'), ('allow', 'Allow')):
        found = ask(**{key: 'one.test\ntwo.test'})
        check(name.lower() in found['said'].lower(), f'the review names the {name} list when a file changes it')


with Fox({}) as fox:
    settings = fox.open('settings.html')
    fox.until(lambda: fox.page(settings, "return !document.getElementById('save').disabled"))
    config = fox.page(settings, "return (await browser.runtime.sendMessage({action:'info'})).config")
    review(lambda js: fox.page(settings, js, timeout=20), config, ['auto', 'cname', 'documents'])
finish()
