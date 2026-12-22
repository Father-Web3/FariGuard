"""An unpacked copy whose files are replaced by a newer version while Chrome is closed.

Chrome keeps the worker's scripts from the last time it was loaded or reloaded.
After the next start the worker has to run the new files, like the pages and
the packaged rules do."""
import json
import tempfile

from kit import EXT, Chrome, Error, check, finish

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


with tempfile.TemporaryDirectory() as folder, Chrome(profile=folder, change=release('first', VERSION)) as chrome:
    # Chrome runs unpacked extensions only in developer mode.
    page = chrome.context.new_page()
    page.goto('chrome://extensions/')
    page.evaluate('new Promise(done=>chrome.developerPrivate.updateProfileConfiguration({inDeveloperMode:true},done))')
    chrome.send({'action': 'rules', 'custom': '||mine.test^'})
    check(parts(chrome) == {'worker': 'first', 'its scripts': 'first', 'version': VERSION, 'pages': 'first', 'rules': 'first'}, f'the first release runs ({parts(chrome)})')

    chrome.ask("await chrome.storage.local.remove('log')")
    chrome.stop()
    log = start(chrome)
    check(log.count('first starts') == 1, f'a restart with the same files starts the worker once ({log})')

    chrome.ask("await chrome.storage.local.remove('log')")
    chrome.stop()
    chrome.change = release('second', NEWER)
    chrome.make()
    log = start(chrome)
    now = parts(chrome)
    check(now['version'] == NEWER and now['pages'] == 'second' and now['rules'] == 'second', f'after the files are replaced, the pages and packaged rules are the new ones ({now})')
    check(now['worker'] == 'second' and now['its scripts'] == 'second', f'and so is the worker ({now}, {log})')
    saved = chrome.ask("return (await chrome.storage.local.get('wake')).wake.saved.custom")
    check(saved == '||mine.test^', f'My filters are kept ({saved})')

    chrome.ask("await chrome.storage.local.remove('log')")
    chrome.stop()
    log = start(chrome)
    now = parts(chrome)
    check(now['worker'] == 'second', f'the next start runs the new worker ({now["worker"]})')
    check(len(log) <= 2, f'and starts it once ({log})')

finish()
