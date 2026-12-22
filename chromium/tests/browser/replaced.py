"""An unpacked copy whose files are replaced by a newer version while Chrome is closed.

Chrome keeps the worker's scripts from the last time the copy was loaded or
reloaded, while its pages and packaged rules come from the new files. Settings
says so and restarts Fari Guard when asked. Fari Guard never does so by itself:
with developer mode off, that can switch the copy off."""
import faulthandler
import json
import tempfile

from kit import EXT, Chrome, Error, check, finish

# Shows where it waits and ends, should the browser ever stop answering.
faulthandler.dump_traceback_later(150, exit=True)

VERSION, NEWER = json.loads((EXT / 'manifest.json').read_text())['version'], '99.0.0'


def release(name, version):
    """The files of a release: its version, and which release each part is from."""
    log = f'''self.release='{name}';{{const note=what=>navigator.locks.request('log',async()=>{{
      const {{log=[]}}=await chrome.storage.local.get('log');await chrome.storage.local.set({{log:[...log,'{name} '+what]}});}});
      note('starts');chrome.runtime.onInstalled.addListener(d=>note(d.reason));}}\n'''

    def change(file, text):
        if file in ('manifest.json', 'background.js'):
            text = text.replace(f'"{VERSION}"', f'"{version}"').replace(f"'{VERSION}'", f"'{version}'")
        if file == 'background.js':
            return log + text
        if file == 'engine.js':
            return f"self.engine='{name}';\n" + text
        if file == 'settings.js':
            return f"window.release='{name}';\n" + text
        if file == 'rules/core.json':
            rule = {'id': 900001, 'priority': 1, 'action': {'type': 'block'}, 'condition': {'urlFilter': f'||{name}.test^', 'resourceTypes': ['image']}}
            return json.dumps(json.loads(text) + [rule])
        return text
    return change


def settle(chrome):
    """Waits until the worker is quiet. It may have restarted the extension,
    which closes its pages."""
    seen = None
    for _ in range(12):
        try:
            if chrome.asking.is_closed():
                chrome.asking = chrome.open('settings.html')
            chrome.ready()
            now = chrome.ask("return (await chrome.storage.local.get('log')).log")
            if now == seen:
                return now
            seen = now
        except Error:
            chrome.asking.close()
        chrome.context.pages[0].wait_for_timeout(500)
    return seen


def start(chrome):
    try:
        chrome.start()
    except Error:  # the page it opened is gone
        chrome.asking = chrome.context.new_page()
        chrome.asking.close()
    return settle(chrome)


def parts(chrome):
    """Which release each part runs from."""
    blocks = "chrome.declarativeNetRequest.testMatchOutcome({url:'https://'+name+'.test/a.gif',type:'image',initiator:'https://news.test'}).then(r=>r.matchedRules.length)"
    worker = chrome.worker('return [self.release,self.engine]')
    return {'worker': worker[0], 'its scripts': worker[1], 'version': chrome.ask('return chrome.runtime.getManifest().version'),
            'pages': chrome.ask('return window.release'),
            'rules': chrome.ask(f"const out=[];for(const name of ['first','second']) if(await {blocks}) out.push(name);return out.join()")}


def notice(chrome, kind=None):
    """What Settings says in its banner, once it has loaded. kind: another way
    of being installed than unpacked."""
    page = chrome.context.new_page()
    if kind:
        page.add_init_script(f"chrome.management.getSelf=async()=>({{installType:'{kind}'}})")
    page.goto(f'chrome-extension://{chrome.id}/settings.html')
    page.wait_for_function("!document.getElementById('save').disabled", timeout=10000)
    page.wait_for_timeout(500)
    return page, page.evaluate("document.getElementById('banner').hidden?'':document.getElementById('bannerText').textContent")


with tempfile.TemporaryDirectory() as folder, Chrome(profile=folder, change=release('first', VERSION)) as chrome:
    # Chrome restarts unpacked extensions only in developer mode.
    page = chrome.context.new_page()
    page.goto('chrome://extensions/')
    page.evaluate('new Promise(done=>chrome.developerPrivate.updateProfileConfiguration({inDeveloperMode:true},done))')
    page.close()
    chrome.send({'action': 'rules', 'custom': '||mine.test^'})
    now = parts(chrome)
    check(now == {'worker': 'first', 'its scripts': 'first', 'version': VERSION, 'pages': 'first', 'rules': 'first'}, f'the first release runs ({now})')

    chrome.ask("await chrome.storage.local.remove('log')")
    chrome.stop()
    log = start(chrome)
    check(log.count('first starts') == 1, f'a restart with the same files starts the worker once ({log})')
    page, said = notice(chrome)
    check(said == '', f'and Settings has nothing to say ({said!r})')
    page.close()

    chrome.ask("await chrome.storage.local.remove('log')")
    chrome.stop()
    chrome.change = release('second', NEWER)
    chrome.make()
    log = start(chrome)
    now = parts(chrome)
    check(now['version'] == NEWER and now['pages'] == 'second' and now['rules'] == 'second', f'after the files are replaced, the pages and packaged rules are the new ones ({now})')
    check('second starts' not in log, f'nothing restarts by itself ({log})')
    page, said = notice(chrome, 'normal')
    check(said == '', f'a copy from a store never says so ({said!r})')
    page.close()
    page, said = notice(chrome)
    check('files of Fari Guard were replaced' in said, f'Settings says that the browser still runs the old version ({said!r})')
    # One banner: a question that is open comes first, and then the notice again.
    says = lambda: page.inner_text('#bannerText') if page.is_visible('#banner') else ''
    page.set_input_files('#file', {'name': 'a.json', 'mimeType': 'application/json', 'buffer': b'{"block":"","allow":"","malware":false}'})
    chrome.until(lambda: 'imported settings' in says(), 5)
    chrome.send({'action': 'flag', 'key': 'badge', 'value': False})
    page.wait_for_timeout(500)
    asked = says()
    page.click('#bannerActions button:nth-child(2)')
    chrome.until(lambda: 'were replaced' in says(), 5)
    check('imported settings' in asked and 'were replaced' in says(), f'it waits for the review of a settings file ({asked!r}, then {says()!r})')
    page.evaluate("rulesConflict('||other.test^')")
    asked = says()
    page.click('#bannerActions button:nth-child(2)')
    check('another Settings tab' in asked and 'were replaced' in says(), f'and for a question about My filters ({asked!r}, then {says()!r})')
    if said:
        other = chrome.context.new_page()
        page.click('#bannerActions button')
        other.wait_for_timeout(1500)
    log = settle(chrome)
    now = parts(chrome)
    check(now['worker'] == 'second' and now['its scripts'] == 'second', f'its button starts the new worker ({now}, {log})')
    saved = chrome.ask("return (await chrome.storage.local.get('wake')).wake.saved.custom")
    check(saved == '||mine.test^', f'My filters are kept ({saved})')
    page, said = notice(chrome)
    check(said == '', f'and the notice is gone ({said!r})')
    page.close()

    chrome.ask("await chrome.storage.local.remove('log')")
    chrome.stop()
    log = start(chrome)
    now = parts(chrome)
    check(now['worker'] == 'second' and len(log) <= 2, f'the next start runs the new worker, once ({now["worker"]}, {log})')

finish()
